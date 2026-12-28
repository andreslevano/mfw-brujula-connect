import { dataPayloadSchema, MASTER_ENTITIES } from '@brujula/canonical-model';
import { connectionIdSchema, filterSchema, specMappingSchema, systemIdSchema, targetIdSchema } from '@brujula/config';
import {
  API_PRODUCTS, createServer, customerIdSchema, newTraceId, notFound, registerPush, requireCaller, tenantIdSchema,
  type CallerVerifier, type Db, type Logger, type PayloadStore, type ProcessedEvents, type CustomerRegistry,
} from '@brujula/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { FailedMessages } from './failed.js';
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
  failed: FailedMessages;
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

  // Propuestas de mapping para el borrador de una conexión (plan, PR 10). No guarda nada: lo guarda la consola en el borrador.
  app.post('/internal/mappings/propose', async (req) => {
    const b = z.object({
      entity: z.enum(MASTER_ENTITIES),
      samples: z.record(z.string().regex(/^x_[a-z0-9_]{1,80}$/), z.unknown()),
      products: z.array(z.enum(API_PRODUCTS)).max(10),
      taken: z.array(z.string().max(100)).max(300).default([]),
    }).parse(req.body);
    return { proposals: await deps.mappings.proposeFor(b.entity, b.samples, b.products, b.taken) };
  });

  // Paridad entre la v1 y una conexión publicada (plan, PR 8): guarda el resultado en el cliente final.
  app.post('/internal/parity', async (req) => {
    const b = actor.extend({
      customer_id: customerIdSchema,
      tenant_id: tenantIdSchema,
      connection_id: connectionIdSchema,
      samples: z.partialRecord(z.enum(MASTER_ENTITIES), dataPayloadSchema.shape.records.max(50).or(z.array(z.never()).length(0))),
    }).parse(req.body);
    return p.parity({ customer_id: b.customer_id, tenant_id: b.tenant_id, connection_id: b.connection_id, by: b.actor, samples: b.samples });
  });

  // Simulación de una conexión con registros de muestra: sin escribir ni entregar nada (plan, PR 10).
  app.post('/internal/simulate', async (req) => {
    const b = z.object({
      customer_id: customerIdSchema,
      tenant_id: tenantIdSchema,
      entity: z.enum(MASTER_ENTITIES),
      records: dataPayloadSchema.shape.records.max(10),
      targets: z.array(z.object({
        target_id: targetIdSchema,
        system_id: systemIdSchema,
        fields: z.array(z.string().min(1).max(100)).max(200),
        filters: z.array(filterSchema).max(20).default([]),
        mapping: z.array(specMappingSchema).max(300).default([]),
      })).min(1).max(20),
    }).parse(req.body);
    return { rows: await p.simulate(b) };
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
  app.post('/jobs/collect-failed', async () => deps.failed.collect());

  // Entregas fallidas desde la consola: el cliente llega de la sesión y se compara con el del mensaje.
  const failedBody = actor.extend({ customer_id: customerIdSchema });
  app.post('/internal/failed/:id/replay', async (req) => {
    const b = failedBody.parse(req.body);
    await deps.failed.replay(id(req.params), b.customer_id, b.actor);
    return { ok: true };
  });
  app.post('/internal/failed/:id/discard', async (req) => {
    const b = failedBody.parse(req.body);
    await deps.failed.discard(id(req.params), b.customer_id, b.actor);
    return { ok: true };
  });
  return app;
}
