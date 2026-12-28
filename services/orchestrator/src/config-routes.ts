import {
  connectionIdSchema,
  connectorTypeSchema,
  systemIdSchema,
  targetIdSchema,
  type ConfigService,
} from '@brujula/config';
import { BrujulaError, customerIdSchema, roleSchema, tenantIdSchema, type Db } from '@brujula/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

/**
 * Configuración de sistemas y conexiones (ADR 0021 y diseño multicliente §6). La consola comprueba el permiso y manda
 * quién actúa, con el cliente de su sesión; `ConfigService` vuelve a comprobar el rol y que todo sea de ese cliente.
 * Solo se llega aquí con OIDC desde la consola.
 */
const actor = z
  .object({ email: z.string().min(1).max(200), role: roleSchema, customer_id: customerIdSchema })
  .transform((a) => ({ email: a.email, role: a.role, customerId: a.customer_id }));
const rev = z.number().int().nonnegative();
const conn = z.object({ id: connectionIdSchema });

export function registerConfigRoutes(app: FastifyInstance, config: ConfigService, db: Db): void {
  app.post('/internal/config/systems', async (req) => {
    const b = z.object({ actor, type: connectorTypeSchema, name: z.string().min(1).max(120), tenant_id: tenantIdSchema.nullable().default(null), config: z.unknown() }).parse(req.body);
    if (b.tenant_id) await activeTenant(db, b.tenant_id);
    const { id } = await config.createSystem(b, b.actor);
    return { id };
  });
  app.post('/internal/config/systems/:id', async (req) => {
    const { id } = z.object({ id: systemIdSchema }).parse(req.params);
    const b = z
      .object({ actor, rev, name: z.string().min(1).max(120).optional(), config: z.unknown().optional(), status: z.enum(['activo', 'desactivado']).optional() })
      .parse(req.body);
    const s = await config.updateSystem(id, b, b.rev, b.actor);
    return { rev: s.rev };
  });

  // Credencial: solo se escribe. La respuesta lleva la caducidad, nunca el valor.
  app.post('/internal/config/systems/:id/credential', async (req) => {
    const { id } = z.object({ id: systemIdSchema }).parse(req.params);
    const b = z.object({ actor, credential: z.record(z.string(), z.string().max(1000)) }).parse(req.body);
    return config.setCredential(id, b.credential, b.actor);
  });
  app.post('/internal/config/systems/:id/test', async (req) => {
    const { id } = z.object({ id: systemIdSchema }).parse(req.params);
    return config.testSystem(id, z.object({ actor }).parse(req.body).actor);
  });
  // La firma del webhook se devuelve esta única vez.
  app.post('/internal/config/systems/:id/webhook-secret', async (req) => {
    const { id } = z.object({ id: systemIdSchema }).parse(req.params);
    return config.issueWebhookSecret(id, z.object({ actor }).parse(req.body).actor);
  });

  // Paridad con la v1 (plan, PR 8): la conexión equivalente y la ruta de cada cliente final.
  const tenantParam = z.object({ tenantId: tenantIdSchema });
  app.post('/internal/config/tenants/:tenantId/v1-template', async (req) => {
    const { tenantId } = tenantParam.parse(req.params);
    return config.v1Template(tenantId, z.object({ actor }).parse(req.body).actor);
  });
  app.post('/internal/config/tenants/:tenantId/routing', async (req) => {
    const { tenantId } = tenantParam.parse(req.params);
    const b = z.object({ actor, connection_id: connectionIdSchema.nullable() }).parse(req.body);
    return config.setRouting(tenantId, b.connection_id, b.actor);
  });

  app.post('/internal/config/connections', async (req) => {
    const b = z.object({ actor, tenant_id: tenantIdSchema.nullable().default(null), name: z.string().min(1).max(120), source_system_id: systemIdSchema }).parse(req.body);
    if (b.tenant_id) await activeTenant(db, b.tenant_id);
    return config.createConnection(b, b.actor);
  });
  app.post('/internal/config/connections/:id/draft', async (req) => {
    const { id } = conn.parse(req.params);
    const b = z.object({ actor, rev, spec: z.unknown() }).parse(req.body);
    return config.saveDraft(id, b.spec, b.rev, b.actor);
  });
  app.post('/internal/config/connections/:id/validate', async (req) => {
    const { id } = conn.parse(req.params);
    const b = z.object({ actor, rev }).parse(req.body);
    return config.validate(id, b.rev, b.actor);
  });
  app.post('/internal/config/connections/:id/publish', async (req) => {
    const { id } = conn.parse(req.params);
    const b = z.object({ actor, rev }).parse(req.body);
    return config.publish(id, b.rev, b.actor);
  });
  app.post('/internal/config/connections/:id/rollback', async (req) => {
    const { id } = conn.parse(req.params);
    const b = z.object({ actor, rev }).parse(req.body);
    return config.rollback(id, b.rev, b.actor);
  });
  app.post('/internal/config/connections/:id/active', async (req) => {
    const { id } = conn.parse(req.params);
    const b = z.object({ actor, rev, active: z.boolean() }).parse(req.body);
    return config.setConnectionActive(id, b.active, b.rev, b.actor);
  });
  app.post('/internal/config/connections/:id/targets/:targetId', async (req) => {
    const p = z.object({ id: connectionIdSchema, targetId: targetIdSchema }).parse(req.params);
    const b = z.object({ actor, enabled: z.boolean() }).parse(req.body);
    return config.setTargetEnabled(p.id, p.targetId, b.enabled, b.actor);
  });
}

/** Los sistemas y conexiones de un cliente solo se crean mientras está de alta. */
async function activeTenant(db: Db, tenantId: string): Promise<void> {
  if (!(await db.activeTenant(tenantId))) throw new BrujulaError('no_encontrado', 'El cliente no existe o está de baja', { status: 404 });
}
