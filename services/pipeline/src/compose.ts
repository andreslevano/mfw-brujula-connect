import { PublishedConfigReader } from '@brujula/config';
import { ContractDeliveryAdapter } from '@brujula/connectors';
import {
  createCallerVerifier,
  createDb,
  createLineageStore,
  createLogger,
  createPayloadStore,
  createSecretStore,
  CustomerRegistry,
  loadRuntime,
  OAuthTokenProvider,
  optionalUrl,
  ProcessedEvents,
  PubSubBus,
  PubSubDeadLetterReader,
  withCustomers,
} from '@brujula/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { buildPipeline } from './app.js';
import { HeuristicMapper, VertexMapper } from './mapper.js';
import { FailedMessages } from './failed.js';
import { MappingService } from './mappings.js';
import { Pipeline } from './pipeline.js';

const config = z.object({
  AVOCAT_URL: optionalUrl,
  NORTE_URL: optionalUrl,
  VERTEX_LOCATION: z.string().default('europe-west1'),
  VERTEX_MODEL: z.string().default('gemini-2.5-flash'),
  PARK_RETRY_MS: z.coerce.number().int().positive().optional(),
});

export async function compose(env: NodeJS.ProcessEnv = process.env): Promise<FastifyInstance> {
  const rt = loadRuntime(env);
  const c = config.parse(env);
  const logger = createLogger('pipeline');
  const db = createDb(rt);
  const customers = new CustomerRegistry(db);
  const payloads = createPayloadStore(rt);
  const lineage = withCustomers(createLineageStore(rt), customers);
  const urls = { avocat: c.AVOCAT_URL, norte: c.NORTE_URL };
  const mappings = new MappingService(
    db,
    rt.isLocal ? new HeuristicMapper() : new VertexMapper(rt.project, c.VERTEX_LOCATION, c.VERTEX_MODEL, logger),
    lineage,
  );
  const bus = new PubSubBus(rt.project, payloads);
  return buildPipeline({
    logger,
    verifier: createCallerVerifier(rt, env),
    processed: new ProcessedEvents(db.fs, 'pipeline'),
    customers,
    payloads,
    db,
    mappings,
    pipeline: new Pipeline({
      db, payloads, lineage, mappings, logger,
      bus,
      delivery: new ContractDeliveryAdapter(urls, new OAuthTokenProvider(createSecretStore(rt), urls)),
      parkRetryMs: c.PARK_RETRY_MS,
      config: new PublishedConfigReader(db.fs),
    }),
    failed: new FailedMessages({ db, bus, payloads, logger, reader: new PubSubDeadLetterReader(rt.project) }),
  });
}
