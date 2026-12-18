import { SourceRegistry } from './sources.js';
import {
  CachedSecretReader,
  createDb,
  createLineageStore,
  createLogger,
  createPayloadStore,
  createSecretStore,
  CustomerRegistry,
  FirestoreNonceStore,
  loadRuntime,
  PubSubBus,
  withCustomers,
} from '@brujula/shared';
import type { FastifyInstance } from 'fastify';
import { buildIngress, firestoreForeignTenantQuarantine } from './app.js';

/** Monta el servicio con las dependencias reales del entorno. */
export async function compose(env: NodeJS.ProcessEnv = process.env): Promise<FastifyInstance> {
  const rt = loadRuntime(env);
  const db = createDb(rt);
  const payloads = createPayloadStore(rt);
  const customers = new CustomerRegistry(db);
  return buildIngress({
    logger: createLogger('ingress'),
    bus: new PubSubBus(rt.project, payloads),
    secrets: new CachedSecretReader(createSecretStore(rt), rt.isLocal ? 1_000 : 60_000),
    nonces: new FirestoreNonceStore(db.fs),
    lineage: withCustomers(createLineageStore(rt), customers),
    customers,
    sources: new SourceRegistry(db.fs, rt.isLocal ? 1_000 : 30_000),
    quarantineForeignTenant: firestoreForeignTenantQuarantine(db, payloads),
    trustedProxies: rt.isLocal ? 0 : 1,
    rateLimitPerMinute: rt.isLocal ? 100_000 : 600,
  });
}
