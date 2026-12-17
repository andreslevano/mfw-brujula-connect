import { GoogleAuth } from 'google-auth-library';
import { z } from 'zod';
import { BrujulaError } from './errors.js';

/**
 * API de administración de Identity Platform, para lo que el SDK de Admin no hace: crear tenants con el registro
 * desactivado y buscarlos por nombre. En local va al emulador, que acepta el token
 * `owner`; en GCP, con la cuenta de servicio de quien llama.
 */
export class IdpAdmin {
  private readonly google = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  constructor(
    private readonly project: string,
    private readonly emulator: string | undefined = process.env.FIREBASE_AUTH_EMULATOR_HOST,
  ) {}

  get emulated(): boolean {
    return Boolean(this.emulator);
  }

  private async call(method: string, path: string, body?: unknown): Promise<Response> {
    const base = this.emulator ? `http://${this.emulator}/identitytoolkit.googleapis.com` : 'https://identitytoolkit.googleapis.com';
    const token = this.emulator ? 'owner' : await this.google.getAccessToken();
    return fetch(`${base}/v2/projects/${this.project}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
  }

  /** Solo el estado: el cuerpo de error puede repetir datos del cliente. */
  private fail(what: string, status: number): never {
    throw new BrujulaError('idp_failed', `Identity Platform respondió ${status} al ${what}`, { retryable: status >= 500 || status === 429 });
  }

  async createTenant(config: TenantConfig): Promise<string> {
    const res = await this.call('POST', '/tenants', config);
    if (!res.ok) this.fail('crear el tenant', res.status);
    const { name } = z.object({ name: z.string().regex(/\/tenants\/[^/]+$/) }).parse(await res.json());
    return name.slice(name.lastIndexOf('/') + 1);
  }

  /** Para que crear un tenant sea idempotente aunque se corte entre crearlo y guardar su id. */
  async findTenant(displayName: string): Promise<string | null> {
    let page = '';
    do {
      const res = await this.call('GET', `/tenants?pageSize=100${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
      if (!res.ok) this.fail('listar los tenants', res.status);
      const body = z.object({ tenants: z.array(z.object({ name: z.string(), displayName: z.string().optional() })).optional(), nextPageToken: z.string().optional() })
        .parse(await res.json());
      const hit = body.tenants?.find((t) => t.displayName === displayName);
      if (hit) return hit.name.slice(hit.name.lastIndexOf('/') + 1);
      page = body.nextPageToken ?? '';
    } while (page);
    return null;
  }
}

/**
 * Configuración de cada tenant, en una sola llamada (el SDK de Admin no permite desactivar el registro):
 * - email con enlace, sin contraseña;
 * - nadie se da de alta ni se borra desde el navegador: las cuentas las crea el servidor.
 *
 * Identity Platform solo admite nombres de 4–20 caracteres, letras, números y guiones, empezando por letra.
 */
export function tenantConfig(prefix: 'c' | 't', name: string) {
  return {
    displayName: `${prefix}-${name.replace(/^(tn|cus)_/, '').replace(/[^a-z0-9-]/g, '')}`.slice(0, 20).replace(/-+$/, ''),
    allowPasswordSignup: true,
    enableEmailLinkSignin: true,
    enableAnonymousUser: false,
    client: { permissions: { disabledUserSignup: true, disabledUserDeletion: true } },
  };
}
export type TenantConfig = ReturnType<typeof tenantConfig>;
