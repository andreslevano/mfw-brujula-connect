import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SecretManagerServiceClient } from '@google-cloud/secret-manager';
import { BrujulaError } from './errors.js';
import { newUuid } from './ids.js';
import type { Runtime } from './runtime.js';

/** Acceso a secretos por nombre. El código y Firestore solo manejan referencias (`secret_ref`). */
export interface SecretStore {
  get(name: string): Promise<string | null>;
  /** Crea el secreto si no existe y añade una versión; desactiva las anteriores. */
  set(name: string, value: string, opts?: { labels?: Record<string, string> }): Promise<void>;
  /** Deja el secreto sin ninguna versión utilizable. */
  disable(name: string): Promise<void>;
}

const NAME = /^[a-zA-Z0-9_-]{1,255}$/;
function assertName(name: string): void {
  if (!NAME.test(name)) throw new BrujulaError('invalid_secret_name', 'Nombre de secreto no válido', { status: 400 });
}

export const secretNames = {
  odooMfwWebhook: 'odoo-mfw-webhook-hmac',
  odooMfwApiKey: 'odoo-mfw-api-key',
  /** Código de 4 cifras que da derecho a crear una cuenta desde la web. Lo pone MFW. */
  signupInviteCode: 'signup-invite-code',
  oauthClient: (product: string) => `oauth-client-${product.replace('_', '-')}`,
  productWebhook: (product: string) => `product-${product.replace('_', '-')}-webhook-hmac`,
  erpApiKey: (tenantId: string) => `erp-${tenantId}-api-key`,
  erpWebhook: (tenantId: string) => `erp-${tenantId}-webhook-hmac`,
};

export class MemorySecretStore implements SecretStore {
  private readonly values = new Map<string, string>();
  async get(name: string): Promise<string | null> {
    return this.values.get(name) ?? null;
  }
  async set(name: string, value: string): Promise<void> {
    assertName(name);
    this.values.set(name, value);
  }
  async disable(name: string): Promise<void> {
    this.values.delete(name);
  }
}

/** Solo para local: un fichero por secreto en `.local/secrets` (ignorado por git), compartido entre procesos. */
export class FileSecretStore implements SecretStore {
  constructor(private readonly dir: string) {}
  private path(name: string): string {
    assertName(name);
    return join(this.dir, name);
  }
  async get(name: string): Promise<string | null> {
    try {
      return await readFile(this.path(name), 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }
  async set(name: string, value: string): Promise<void> {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const tmp = `${this.path(name)}.${newUuid()}`;
    await writeFile(tmp, value, { mode: 0o600 });
    await rename(tmp, this.path(name));
  }
  async disable(name: string): Promise<void> {
    await rm(this.path(name), { force: true });
  }
}

const GRPC_NOT_FOUND = 5;
const GRPC_ALREADY_EXISTS = 6;
const GRPC_FAILED_PRECONDITION = 9;
const code = (e: unknown): number | undefined => (e as { code?: number }).code;

export class GcpSecretStore implements SecretStore {
  constructor(
    private readonly project: string,
    private readonly location = 'europe-southwest1',
    private readonly client = new SecretManagerServiceClient(),
  ) {}
  private path(name: string): string {
    assertName(name);
    return `projects/${this.project}/secrets/${name}`;
  }
  async get(name: string): Promise<string | null> {
    try {
      const [v] = await this.client.accessSecretVersion({ name: `${this.path(name)}/versions/latest` });
      const data = v.payload?.data;
      return data ? Buffer.from(data as Uint8Array).toString('utf8') : null;
    } catch (e) {
      // Sin versiones, o con la última desactivada: para quien llama, no hay secreto.
      if (code(e) === GRPC_NOT_FOUND || code(e) === GRPC_FAILED_PRECONDITION) return null;
      throw e;
    }
  }
  async set(name: string, value: string, opts: { labels?: Record<string, string> } = {}): Promise<void> {
    try {
      await this.client.createSecret({
        parent: `projects/${this.project}`,
        secretId: name,
        secret: {
          labels: opts.labels ?? {},
          replication: { userManaged: { replicas: [{ location: this.location }] } },
        },
      });
    } catch (e) {
      if (code(e) !== GRPC_ALREADY_EXISTS) throw e;
    }
    const [created] = await this.client.addSecretVersion({
      parent: this.path(name),
      payload: { data: Buffer.from(value, 'utf8') },
    });
    await this.disableExcept(name, created.name ?? undefined);
  }
  async disable(name: string): Promise<void> {
    await this.disableExcept(name, undefined);
  }
  private async disableExcept(name: string, keep: string | undefined): Promise<void> {
    try {
      const [versions] = await this.client.listSecretVersions({ parent: this.path(name), filter: 'state:ENABLED' });
      await Promise.all(
        versions
          .filter((v) => v.name && v.name !== keep)
          .map((v) => this.client.disableSecretVersion({ name: v.name as string })),
      );
    } catch (e) {
      if (code(e) !== GRPC_NOT_FOUND) throw e;
    }
  }
}

/** Caché corta para no leer Secret Manager en cada webhook; una revocación tarda como mucho `ttlMs`. */
export class CachedSecretReader {
  private readonly cache = new Map<string, { value: string | null; until: number }>();
  constructor(
    private readonly store: SecretStore,
    private readonly ttlMs = 60_000,
  ) {}
  async get(name: string): Promise<string | null> {
    const hit = this.cache.get(name);
    if (hit && hit.until > Date.now()) return hit.value;
    const value = await this.store.get(name);
    if (this.cache.size > 5_000) this.cache.clear();
    this.cache.set(name, { value, until: Date.now() + this.ttlMs });
    return value;
  }
}

export function createSecretStore(rt: Runtime): SecretStore {
  return rt.isLocal ? new FileSecretStore(join(rt.localDir, 'secrets')) : new GcpSecretStore(rt.project);
}
