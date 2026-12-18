import { PublishedConfigReader } from '@brujula/config';
import {
  createCallerVerifier,
  createDb,
  createLineageStore,
  createLogger,
  createPayloadStore,
  createSecretStore,
  CustomerRegistry,
  InternalClient,
  loadRuntime,
  ProcessedEvents,
  PubSubBus,
  withCustomers,
} from '@brujula/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { buildErpConnector } from './app.js';
import { ErpConnector } from './service.js';

const config = z.object({ PIPELINE_URL: z.url() });

export async function compose(env: NodeJS.ProcessEnv = process.env): Promise<FastifyInstance> {
  const rt = loadRuntime(env);
  const c = config.parse(env);
  const logger = createLogger('erp-connector');
  const db = createDb(rt);
  const customers = new CustomerRegistry(db);
  const payloads = createPayloadStore(rt);
  const pipeline = new InternalClient(rt, 'pipeline', c.PIPELINE_URL);
  return buildErpConnector({
    logger,
    verifier: createCallerVerifier(rt, env),
    processed: new ProcessedEvents(db.fs, 'erp-connector'),
    customers,
    payloads,
    connector: new ErpConnector({
      db,
      bus: new PubSubBus(rt.project, payloads),
      secrets: createSecretStore(rt),
      lineage: withCustomers(createLineageStore(rt), customers),
      logger,
      pipeline: {
        ensureMappings: async (tenantId, object, samples) => {
          await pipeline.call(z.looseObject({}), { path: `/internal/tenants/${tenantId}/mappings/${object}/ensure`, body: { samples } });
        },
      },
      config: new PublishedConfigReader(db.fs),
      allowLocalOdoo: rt.isLocal,
      pollMs: rt.isLocal ? 300 : 2_000,
    }),
  });
}
