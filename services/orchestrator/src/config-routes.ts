import {
  connectionIdSchema,
  connectorTypeSchema,
  ownerSchema,
  systemIdSchema,
  targetIdSchema,
  type ConfigService,
} from '@brujula/config';
import { BrujulaError, roleSchema, tenantIdSchema, type Db } from '@brujula/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

/**
 * Configuración de sistemas y conexiones (ADR 0021). La consola comprueba el permiso y manda quién actúa;
 * `ConfigService` lo vuelve a comprobar con ese rol. Solo se llega aquí con OIDC desde la consola.
 */
const actor = z.object({ email: z.string().min(1).max(200), role: roleSchema });
const rev = z.number().int().nonnegative();
const conn = z.object({ id: connectionIdSchema });

export function registerConfigRoutes(app: FastifyInstance, config: ConfigService, db: Db): void {
  app.post('/internal/config/systems', async (req) => {
    const b = z.object({ actor, type: connectorTypeSchema, name: z.string().min(1).max(120), owner: ownerSchema, config: z.unknown() }).parse(req.body);
    if (b.owner.kind === 'client') await activeTenant(db, b.owner.tenant_id);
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

  app.post('/internal/config/connections', async (req) => {
    const b = z.object({ actor, tenant_id: tenantIdSchema, name: z.string().min(1).max(120), source_system_id: systemIdSchema }).parse(req.body);
    await activeTenant(db, b.tenant_id);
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
