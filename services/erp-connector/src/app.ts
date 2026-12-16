import {
  createServer,
  newTraceId,
  registerPush,
  requireCaller,
  tenantIdSchema,
  type CallerVerifier,
  type Logger,
  type PayloadStore,
  type ProcessedEvents, type CustomerRegistry,
} from '@brujula/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ErpConnector } from './service.js';

const tenant = (params: unknown): string => z.object({ tenantId: tenantIdSchema }).parse(params).tenantId;
const actor = z.object({ actor: z.string().min(1).max(200) });
const apiKey = z.string().trim().min(8).max(200);
const register = actor.extend({ odoo_url: z.string().max(300), service_user: z.string().trim().min(1).max(200), api_key: apiKey });
const rotate = actor.extend({ api_key: apiKey.optional() });
const disable = actor.extend({ trace_id: z.string().regex(/^[0-9a-f]{32}$/).optional() });

export function buildErpConnector(deps: {
  logger: Logger;
  verifier: CallerVerifier;
  processed: ProcessedEvents;
  customers: CustomerRegistry;
  payloads: PayloadStore;
  connector: ErpConnector;
}): FastifyInstance {
  const c = deps.connector;
  const app = createServer(deps.logger);
  requireCaller(app, deps.verifier);
  app.addHook('onClose', () => c.stop());

  registerPush(app, 'data.erp.changed', deps, (event, payload) => c.handleNotice(event, payload));
  registerPush(app, 'data.writeback', deps, (event, payload) => c.handleWriteback(event, payload));

  app.post('/internal/tenants/:tenantId/erp-connection', async (req) => {
    const b = register.parse(req.body);
    return c.register(tenant(req.params), b, b.actor);
  });
  app.post('/internal/tenants/:tenantId/erp-connection/test', async (req) => c.test(tenant(req.params), actor.parse(req.body).actor));
  app.post('/internal/tenants/:tenantId/erp-connection/rotate', async (req) => {
    const b = rotate.parse(req.body);
    return c.rotate(tenant(req.params), b.actor, b.api_key);
  });
  app.post('/internal/tenants/:tenantId/erp-connection/disable', async (req) => {
    const b = disable.parse(req.body);
    await c.disable(tenant(req.params), b.actor, b.trace_id ?? newTraceId());
    return { ok: true };
  });
  app.post('/internal/tenants/:tenantId/initial-load', async (req) => c.startInitialLoad(tenant(req.params), actor.parse(req.body).actor));

  app.post('/jobs/rotate-keys', async () => c.rotateDue());
  app.post('/jobs/resume-loads', async () => c.resumeLoads());
  return app;
}
