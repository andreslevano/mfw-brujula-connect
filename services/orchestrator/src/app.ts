import {
  createServer,
  newTraceId,
  recheckDomains,
  sweepPendingJoins,
  type TenantAccounts,
  type TxtResolver,
  PRODUCTS,
  registerPush,
  requireCaller,
  tenantIdSchema,
  type CallerVerifier,
  type Db,
  type Logger,
  type PayloadStore,
  type ProcessedEvents, type CustomerRegistry,
} from '@brujula/shared';
import type { ConfigService } from '@brujula/config';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { registerConfigRoutes } from './config-routes.js';
import { Orchestrator } from './service.js';

const params = z.object({ tenantId: tenantIdSchema, product: z.enum(PRODUCTS) });
const tenantParams = z.object({ tenantId: tenantIdSchema });
const stepBody = z.object({ trace_id: z.string().regex(/^[0-9a-f]{32}$/).optional() }).nullish();
const actorBody = z.object({ actor: z.string().min(1).max(200) });
const traceOf = (body: unknown): string => stepBody.parse(body)?.trace_id ?? newTraceId();
const notice = z.looseObject({ id: z.number().int().positive() });

export function buildOrchestrator(deps: {
  logger: Logger;
  verifier: CallerVerifier;
  processed: ProcessedEvents;
  customers: CustomerRegistry;
  payloads: PayloadStore;
  orchestrator: Orchestrator;
  config?: { service: ConfigService; db: Db };
  /** Entrada por dominio (§4.4): comprobación diaria del TXT y barrido de cuentas sin demostrar. */
  domains?: { db: Db; accounts: TenantAccounts; txt: TxtResolver };
}): FastifyInstance {
  const o = deps.orchestrator;
  const app = createServer(deps.logger);
  requireCaller(app, deps.verifier);

  // El aviso de Odoo MFW llega con un `tenant_id` provisional (ADR 0013): es donde se crean clientes finales.
  registerPush(app, 'control.cliente', deps, async (event, payload) => {
    await o.handleClientEvent(event, notice.parse(payload).id);
  }, { allowNewTenant: true });

  // Pasos de los workflows
  app.post('/internal/tenants/:tenantId/ensure-admin', async (req) => {
    await o.ensureAdmin(tenantParams.parse(req.params).tenantId, traceOf(req.body));
    return { ok: true };
  });
  app.post('/internal/tenants/:tenantId/provision/:product', async (req) => {
    const p = params.parse(req.params);
    return { state: await o.provision(p.tenantId, p.product, traceOf(req.body)) };
  });
  app.post('/internal/tenants/:tenantId/revoke/:product', async (req) => {
    const p = params.parse(req.params);
    return { state: await o.revoke(p.tenantId, p.product, traceOf(req.body)) };
  });
  app.post('/internal/tenants/:tenantId/revoke-sessions', async (req) => {
    await o.revokeSessions(tenantParams.parse(req.params).tenantId, traceOf(req.body));
    return { ok: true };
  });
  app.post('/internal/tenants/:tenantId/disable-erp', async (req) => {
    await o.disableErp(tenantParams.parse(req.params).tenantId, traceOf(req.body));
    return { ok: true };
  });
  app.post('/internal/tenants/:tenantId/refresh-status', async (req) => ({
    status: await o.refreshStatus(tenantParams.parse(req.params).tenantId),
  }));

  // Acciones de la consola. El rol ya lo ha comprobado la consola; aquí se registra quién fue.
  app.post('/internal/tenants/:tenantId/retry/:product', async (req) => {
    const p = params.parse(req.params);
    return { state: await o.retryNow(p.tenantId, p.product, actorBody.parse(req.body).actor, newTraceId()) };
  });
  app.post('/internal/tasks/:taskId/complete', async (req) => {
    const { taskId } = z.object({ taskId: z.string().regex(/^[\w-]{1,100}$/) }).parse(req.params);
    await o.completeTask(taskId, actorBody.parse(req.body).actor, newTraceId());
    return { ok: true };
  });

  if (deps.config) registerConfigRoutes(app, deps.config.service, deps.config.db);

  // Cloud Scheduler
  app.post('/jobs/retry-provisioning', async () => o.runRetries(newTraceId));
  app.post('/jobs/cleanup', async () => ({ purged: await o.purgeExpired() }));
  // Revoca las firmas de webhook de origen cuyo solape de 24 horas terminó (diseño §6.3).
  const config = deps.config;
  if (config) app.post('/jobs/expire-webhook-secrets', async () => ({ revoked: await config.service.expireWebhookSecrets() }));
  // Cada hora: vuelve a comprobar los dominios verificados hace más de un día y borra las cuentas por dominio de más de 24 h sin entrar.
  const domains = deps.domains;
  if (domains) {
    app.post('/jobs/domains', async () => {
      const { checked, suspended } = await recheckDomains(domains.db, domains.txt);
      for (const d of suspended) {
        deps.logger.error({ alert: 'domain_suspended', customer_id: d.customer_id, domain: d.domain }, 'el TXT del dominio ha desaparecido: entrada por dominio suspendida');
      }
      const swept = await sweepPendingJoins(domains.db, domains.accounts);
      return { checked, suspended: suspended.length, swept };
    });
  }
  return app;
}
