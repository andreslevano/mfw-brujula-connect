import { join } from 'node:path';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { bootstrapPlatform } from '../../scripts/lib/platform-bootstrap.js';
import { createDb, createLineageStore, createSecretStore, IdpAdmin, loadRuntime, type Db, type LineageStore, type Product, type SecretStore } from '@brujula/shared';
import type { FastifyInstance } from 'fastify';
import { compose as composeConnector } from '../../services/erp-connector/src/compose.js';
import { compose as composeIngress } from '../../services/ingress/src/compose.js';
import { compose as composeOrchestrator } from '../../services/orchestrator/src/compose.js';
import { compose as composePipeline } from '../../services/pipeline/src/compose.js';
import { FAKE, local, localEnv, PROJECT, TEST_PORTS } from '../../dev/config.js';
import { resetLocalDir, setupPubSub, SOLUTION_IDS, startFakes, writeFakeSecrets, type Fakes } from '../../dev/stack.js';

export interface Platform extends Fakes {
  db: Db;
  lineage: LineageStore;
  secrets: SecretStore;
  logFile: string;
  call(service: 'orchestrator' | 'pipeline' | 'erp-connector', path: string, body?: unknown): Promise<{ status: number; body: Record<string, unknown> }>;
  /** Da de alta o modifica un cliente en Odoo MFW (con su aviso firmado). */
  saveClient(c: ClientInput): Promise<void>;
  /** Registra el ERP de un cliente como lo hace el portal y configura su webhook. */
  connectErp(tenantId: string, dbName: string): Promise<void>;
  restart(service: 'erp-connector'): Promise<void>;
  stop(): Promise<void>;
}

export interface ClientInput {
  id: number;
  name: string;
  vat?: string;
  country?: string;
  email?: string | false;
  solutions: Product[];
  isClient?: boolean;
  active?: boolean;
}

const COMPOSE = {
  ingress: composeIngress,
  orchestrator: composeOrchestrator,
  pipeline: composePipeline,
  'erp-connector': composeConnector,
};
type Service = keyof typeof COMPOSE;

/** Levanta los cuatro servicios y los servidores falsos contra los emuladores, con el estado a cero. */
/** Propietario de la plataforma en los tests. */
export const PLATFORM_OWNER = 'test-only-propietario@plataforma.example';

export async function startPlatform(env: Record<string, string> = {}): Promise<Platform> {
  const dir = join(process.cwd(), '.local', 'test');
  await resetLocalDir(dir);
  const logFile = join(dir, 'services.log');
  Object.assign(process.env, localEnv(TEST_PORTS, dir), { BRUJULA_LOG_FILE: logFile, PARK_RETRY_MS: '1000' }, env);
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });

  const rt = loadRuntime();
  const secrets = createSecretStore(rt);
  await writeFakeSecrets(process.env);
  const fakes = await startFakes(TEST_PORTS, { autoResults: false });
  const apps = new Map<Service, FastifyInstance>();
  const start = async (s: Service): Promise<void> => {
    const app = await COMPOSE[s](process.env);
    await app.listen({ port: TEST_PORTS[s], host: '127.0.0.1' });
    apps.set(s, app);
  };
  for (const s of Object.keys(COMPOSE) as Service[]) await start(s);
  await setupPubSub(TEST_PORTS);
  const db = createDb(rt);
  // Como en prd: el bootstrap deja el cliente MobilityForWork con su tenant y el propietario de la plataforma.
  await bootstrapPlatform(db, getAuth(getApps().find((a) => a.name === 'harness') ?? initializeApp({ projectId: rt.project }, 'harness')), new IdpAdmin(rt.project), {
    ownerEmail: PLATFORM_OWNER, deleteLegacy: false, log: () => undefined,
  });

  const platform: Platform = {
    ...fakes,
    db,
    secrets,
    logFile,
    lineage: createLineageStore(rt),
    async call(service, path, body = {}) {
      const res = await fetch(`${local(TEST_PORTS[service])}${path}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
    },
    async saveClient(c) {
      const { status } = await fakes.odoo.save('mfw', 'res.partner', {
        id: c.id,
        name: c.name,
        vat: c.vat ?? VALID_NIF,
        country_code: c.country ?? 'ES',
        email: c.email ?? `admin@cliente-${c.id}.example`,
        active: c.active ?? true,
        x_brujula_cliente: c.isClient ?? true,
        x_brujula_soluciones: c.solutions.map((s) => SOLUTION_IDS[s]),
      });
      if (status !== 202) throw new Error(`ingress respondió ${status} al aviso de Odoo MFW`);
    },
    async connectErp(tenantId, dbName) {
      const res = await platform.call('erp-connector', `/internal/tenants/${tenantId}/erp-connection`, {
        odoo_url: `${local(TEST_PORTS.odoo)}/${dbName}`, service_user: 'brujula-service', api_key: FAKE.erpKey(dbName), actor: 'test',
      });
      if (res.status !== 200) throw new Error(`registro del ERP: ${res.status} ${JSON.stringify(res.body)}`);
      fakes.odoo.setWebhook(dbName, { url: `${local(TEST_PORTS.ingress)}/hooks/erp/${tenantId}`, secret: String(res.body.webhook_secret) });
    },
    async restart(s) {
      await apps.get(s)?.close();
      await start(s);
    },
    async stop() {
      await Promise.all([...apps.values()].map((a) => a.close()));
      await fakes.close();
      await db.fs.terminate();
    },
  };
  return platform;
}

export const VALID_NIF = 'B99000127';

export async function waitFor<T>(what: string, fn: () => Promise<T | undefined | null | false>, timeoutMs = 30_000): Promise<T> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > until) throw new Error(`Tiempo agotado esperando: ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export async function stateOf(p: Platform, tenantId: string, product: Product): Promise<string | undefined> {
  return (await p.db.provisioning(tenantId).doc(product).get()).data()?.state;
}
export async function statusOf(p: Platform, tenantId: string): Promise<string | undefined> {
  return (await p.db.tenant(tenantId).get()).data()?.status;
}
