import { MASTER_ENTITIES } from '@brujula/canonical-model';
import {
  createServer, newTraceId, notFound, registerPush, requireCaller, tenantIdSchema,
  type CallerVerifier, type Db, type Logger, type PayloadStore, type ProcessedEvents, type CustomerRegistry,
} from '@brujula/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { MappingService } from './mappings.js';
import type { Pipeline } from './pipeline.js';

const actor = z.object({ actor: z.string().min(1).max(200) });
const id = (params: unknown): string => z.object({ id: z.string().min(1).max(700) }).parse(params).id;

export function buildPipeline(deps: {
  logger: Logger;
  verifier: CallerVerifier;
  processed: ProcessedEvents;
  customers: CustomerRegistry;
  payloads: PayloadStore;
  db: Db;
  pipeline: Pipeline;
  mappings: MappingService;
}): FastifyInstance {
  const p = deps.pipeline;
  const app = createServer(deps.logger);
  requireCaller(app, deps.verifier);

  for (const entity of MASTER_ENTITIES) {
    registerPush(app, `data.${entity}`, deps, (event, payload) => p.handleData(event, payload));
  }
  registerPush(app, 'data.resultado', deps, (event, payload) => p.handleResult(event, payload));
  registerPush(app, 'data.delivery', deps, (event, payload) => p.handleDelivery(event, payload));

  app.post('/internal/tenants/:tenantId/mappings/:object/ensure', async (req) => {
    const { tenantId, object } = z.object({ tenantId: tenantIdSchema, object: z.enum(MASTER_ENTITIES) }).parse(req.params);
    const { samples } = z.object({ samples: z.record(z.string().regex(/^x_[a-z0-9_]{1,80}$/), z.unknown()) }).parse(req.body);
    const tenant = await deps.db.activeTenant(tenantId);
    if (!tenant) throw notFound('El cliente');
    await deps.mappings.ensure(tenant.customer_id, tenantId, object, samples, tenant.contracted);
    return { ok: true };
  });

  app.post('/internal/mappings/:id/decide', async (req) => {
    const b = actor.extend({ source: z.string(), decision: z.enum(['aprobado', 'rechazado']) }).parse(req.body);
    await deps.mappings.decide(id(req.params), b.source, b.decision, b.actor, newTraceId());
    return { ok: true };
  });
  app.post('/internal/quarantine/:id/reprocess', async (req) => {
    const b = actor.extend({ apply_suggestion: z.boolean().default(false) }).parse(req.body);
    return { outcome: await p.reprocess(id(req.params), b.actor, b.apply_suggestion) };
  });
  app.post('/internal/quarantine/:id/discard', async (req) => {
    await p.discard(id(req.params), actor.parse(req.body).actor, newTraceId());
    return { ok: true };
  });
  app.post('/internal/parked/:id/retry', async (req) => ({
    outcome: await p.retryOneParked(id(req.params), actor.parse(req.body).actor),
  }));

  app.post('/jobs/retry-parked', async () => p.retryParked());
  return app;
}
