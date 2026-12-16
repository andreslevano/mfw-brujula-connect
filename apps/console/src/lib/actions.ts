'use server';

import { BrujulaError, isBrujulaError } from '@brujula/shared';
import { PRODUCTS, roleSchema, tenantIdSchema } from '@brujula/shared/domain';
import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { z, ZodError } from 'zod';
import { INVITABLE_ROLES, Invitations } from './invitations';
import type { Permission } from './permissions';
import { ownsTenant } from './data';
import { isDemo, services } from './server';
import { authorize, ForbiddenError, type Session } from './session';

export interface ActionResult {
  ok: boolean;
  message: string;
  /** Secreto del webhook. Se devuelve una sola vez, al registrar el ERP. */
  secret?: { webhook_url: string; webhook_secret: string };
  /** Enlace de invitación. Se devuelve una sola vez, al crearla: el token no se guarda. */
  invitation?: { email: string; url: string };
}

const any = z.looseObject({});
const productSchema = z.enum(PRODUCTS);
const docIdSchema = z.string().min(1).max(700);

/*
 * Aislamiento por cliente (ADR 0026, regla 13). Un id que llega del formulario se comprueba contra el cliente de la
 * sesión antes de llamar a ningún servicio. Lo ajeno responde como lo inexistente: no revela que existe.
 */
const NOT_FOUND = 'No existe o no es de tu cuenta.';

async function ownTenant(s: Session, tenantId: string): Promise<string> {
  if (!(await ownsTenant(s.customerId, tenantId))) throw new ForbiddenError(NOT_FOUND);
  return tenantId;
}

type Scoped = 'quarantine' | 'parked' | 'tasks' | 'mappings';
async function ownDoc(s: Session, collection: Scoped, id: string): Promise<string> {
  const doc = (await services().db[collection].doc(id).get()).data();
  if (doc?.customer_id !== s.customerId) throw new ForbiddenError(NOT_FOUND);
  return id;
}

/** Comprueba el permiso, ejecuta y traduce los errores. Nada se ejecuta sin pasar por aquí. */
async function run(permission: Permission, fn: (s: Session) => Promise<Omit<ActionResult, 'ok'>>): Promise<ActionResult> {
  try {
    const session = await authorize(permission);
    const result = await fn(session);
    // Con un secreto en pantalla no se refresca: el formulario desaparecería y no se puede volver a mostrar.
    if (!result.secret && !result.invitation) revalidatePath('/', 'layout');
    return { ok: true, ...result };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    if (err instanceof ZodError) return { ok: false, message: 'Revisa los datos del formulario.' };
    if (isBrujulaError(err) && err.status < 500) return { ok: false, message: err.message };
    services().logger.error({ err, permission }, 'acción fallida');
    return { ok: false, message: 'No se ha podido completar. Inténtalo de nuevo en unos minutos.' };
  }
}

const OUTCOME: Record<string, string> = {
  entregado: 'Registro válido y entregado.',
  sin_destino: 'Registro válido. Ningún producto activo lo recibe.',
  aparcado: 'Registro válido, a la espera de una dependencia.',
  cuarentena: 'Sigue sin superar la validación.',
  descartado: 'Ya hay una versión posterior: se ha cerrado.',
};
const outcomeSchema = z.object({ outcome: z.string() });

export async function retryProvision(_: unknown, form: FormData): Promise<ActionResult> {
  return run('provision.reintentar', async (s) => {
    const tenant = await ownTenant(s, tenantIdSchema.parse(form.get('tenant')));
    const product = productSchema.parse(form.get('product'));
    const { state } = await services().orchestrator.call(z.object({ state: z.string() }), {
      path: `/internal/tenants/${tenant}/retry/${product}`, body: { actor: s.email },
    });
    return { message: state === 'activo' ? 'Alta completada.' : 'El producto sigue sin responder. Se reintentará solo.' };
  });
}

export async function completeTask(_: unknown, form: FormData): Promise<ActionResult> {
  return run('tareas.cerrar', async (s) => {
    const id = await ownDoc(s, 'tasks', z.string().regex(/^[\w-]{1,100}$/).parse(form.get('id')));
    await services().orchestrator.call(any, { path: `/internal/tasks/${id}/complete`, body: { actor: s.email } });
    return { message: 'Tarea cerrada.' };
  });
}

export async function reprocessQuarantine(_: unknown, form: FormData): Promise<ActionResult> {
  return run('cuarentena.gestionar', async (s) => {
    const id = await ownDoc(s, 'quarantine', docIdSchema.parse(form.get('id')));
    const { outcome } = await services().pipeline.call(outcomeSchema, {
      path: `/internal/quarantine/${encodeURIComponent(id)}/reprocess`,
      body: { actor: s.email, apply_suggestion: form.get('apply') === '1' },
    });
    return { message: OUTCOME[outcome] ?? outcome };
  });
}

export async function discardQuarantine(_: unknown, form: FormData): Promise<ActionResult> {
  return run('cuarentena.gestionar', async (s) => {
    const id = await ownDoc(s, 'quarantine', docIdSchema.parse(form.get('id')));
    await services().pipeline.call(any, { path: `/internal/quarantine/${encodeURIComponent(id)}/discard`, body: { actor: s.email } });
    return { message: 'Registro descartado.' };
  });
}

/** Reproceso en lote (solo `mfw_admin`). No aplica correcciones: eso es fase 2. */
export async function reprocessGroup(_: unknown, form: FormData): Promise<ActionResult> {
  return run('cuarentena.reprocesar_lote', async (s) => {
    const cause = z.string().min(1).max(100).parse(form.get('cause'));
    const snap = await services().db.quarantine.where('status', '==', 'abierta').where('cause_group', '==', cause).limit(200).get();
    const open = snap.docs.filter((d) => d.data().customer_id === s.customerId);
    let fixed = 0;
    for (const doc of open) {
      try {
        const { outcome } = await services().pipeline.call(outcomeSchema, {
          path: `/internal/quarantine/${encodeURIComponent(doc.id)}/reprocess`, body: { actor: s.email },
        });
        if (outcome !== 'cuarentena') fixed++;
      } catch (err) {
        if (!isBrujulaError(err) || err.status >= 500) throw err;
      }
    }
    return { message: `${fixed} de ${open.length} registros ya superan la validación.` };
  });
}

export async function retryParked(_: unknown, form: FormData): Promise<ActionResult> {
  return run('cuarentena.gestionar', async (s) => {
    const id = await ownDoc(s, 'parked', docIdSchema.parse(form.get('id')));
    const { outcome } = await services().pipeline.call(outcomeSchema, {
      path: `/internal/parked/${encodeURIComponent(id)}/retry`, body: { actor: s.email },
    });
    return { message: outcome.startsWith('aparcado') ? 'La dependencia sigue sin existir en el producto.' : (OUTCOME[outcome] ?? outcome) };
  });
}

export async function decideMapping(_: unknown, form: FormData): Promise<ActionResult> {
  return run('mappings.decidir', async (s) => {
    const id = await ownDoc(s, 'mappings', docIdSchema.parse(form.get('id')));
    const source = z.string().min(1).max(100).parse(form.get('source'));
    const decision = z.enum(['aprobado', 'rechazado']).parse(form.get('decision'));
    await services().pipeline.call(any, { path: `/internal/mappings/${encodeURIComponent(id)}/decide`, body: { source, decision, actor: s.email } });
    return { message: decision === 'aprobado' ? 'Mapping aprobado. Se aplica desde el próximo cambio.' : 'Mapping rechazado. El campo no se enviará.' };
  });
}

/** El cliente final de la sesión manda: un `client_admin` nunca puede elegir otro; el personal, solo uno de su cliente. */
async function targetTenant(s: Session, form: FormData): Promise<string> {
  return s.tenantId ?? ownTenant(s, tenantIdSchema.parse(form.get('tenant')));
}

async function testConnection(s: Session, form: FormData): Promise<{ message: string }> {
  const r = await services().connector.call(z.object({ ok: z.boolean(), error: z.string().nullable(), latency_ms: z.number() }), {
    path: `/internal/tenants/${await targetTenant(s, form)}/erp-connection/test`, body: { actor: s.email },
  });
  if (!r.ok) throw new BrujulaError('erp', r.error ?? 'La conexión ha fallado', { status: 409 });
  return { message: `Conexión correcta en ${r.latency_ms} ms. Permisos de lectura verificados.` };
}
async function rotateKey(s: Session, form: FormData): Promise<{ message: string }> {
  const key = z.string().trim().max(200).parse(form.get('api_key') ?? '');
  await services().connector.call(any, {
    path: `/internal/tenants/${await targetTenant(s, form)}/erp-connection/rotate`, body: { actor: s.email, ...(key ? { api_key: key } : {}) }, timeoutMs: 60_000,
  });
  return { message: 'Clave rotada. Caduca en 90 días.' };
}

export async function testErp(_: unknown, form: FormData): Promise<ActionResult> {
  return run('erp.probar', (s) => testConnection(s, form));
}
export async function rotateErp(_: unknown, form: FormData): Promise<ActionResult> {
  return run('erp.rotar', (s) => rotateKey(s, form));
}
export async function runInitialLoad(_: unknown, form: FormData): Promise<ActionResult> {
  return run('erp.probar', async (s) => {
    await services().connector.call(any, { path: `/internal/tenants/${await targetTenant(s, form)}/initial-load`, body: { actor: s.email } });
    return { message: 'Carga inicial en marcha.' };
  });
}

export async function portalTestErp(_: unknown, form: FormData): Promise<ActionResult> {
  return run('portal.gestionar', (s) => testConnection(s, form));
}
export async function portalRotateErp(_: unknown, form: FormData): Promise<ActionResult> {
  return run('portal.gestionar', (s) => rotateKey(s, form));
}
export async function portalRevokeErp(_: unknown, form: FormData): Promise<ActionResult> {
  return run('portal.gestionar', async (s) => {
    await services().connector.call(any, { path: `/internal/tenants/${await targetTenant(s, form)}/erp-connection/disable`, body: { actor: s.email } });
    return { message: 'Acceso revocado. Brújula ya no puede leer ni escribir en tu Odoo.' };
  });
}
export async function portalRegisterErp(_: unknown, form: FormData): Promise<ActionResult> {
  return run('portal.gestionar', async (s) => {
    const body = z
      .object({ odoo_url: z.url().max(300), service_user: z.string().trim().min(1).max(200), api_key: z.string().trim().min(8).max(200) })
      .parse(Object.fromEntries(form));
    const tenant = await targetTenant(s, form);
    const r = await services().connector.call(z.object({ webhook_secret: z.string(), key_expires_at: z.string() }), {
      path: `/internal/tenants/${tenant}/erp-connection`, body: { ...body, actor: s.email }, timeoutMs: 60_000,
    });
    // En prd, `https://hooks-brujula.madcloudconsulting.com` (Terraform); en local, el ingress.
    const hooks = process.env.HOOKS_PUBLIC_URL ?? process.env.INGRESS_URL ?? '';
    return {
      message: 'Conexión verificada y clave guardada. La carga inicial está en marcha.',
      secret: { webhook_url: `${hooks}/hooks/erp/${tenant}`, webhook_secret: r.webhook_secret },
    };
  });
}

/** Solo local: crea el cliente en el Odoo MFW falso, que envía su aviso firmado como en producción. */
export async function simulateClient(_: unknown, form: FormData): Promise<ActionResult> {
  return run('demo.alta', async () => {
    if (!isDemo()) throw new ForbiddenError('La simulación solo existe en local');
    const f = z
      .object({ name: z.string().trim().min(2).max(120), vat: z.string().trim().min(4).max(30), country: z.enum(['ES', 'CL', 'PE', 'CO', 'MX']), email: z.email() })
      .parse({ name: form.get('name'), vat: form.get('vat'), country: form.get('country'), email: form.get('email') });
    const products = z.array(productSchema).min(1).parse(form.getAll('products'));
    const id = Math.floor(Date.now() / 1000) % 1_000_000_000;
    const res = await fetch(`${process.env.ODOO_MFW_URL}/_dev/res.partner/${id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: f.name, vat: f.vat, country_code: f.country, email: f.email, active: true, x_brujula_cliente: true,
        x_brujula_soluciones: products.map((p) => PRODUCTS.indexOf(p) + 1),
      }),
    });
    const { status } = z.object({ status: z.number().nullable() }).parse(await res.json());
    if (status !== 202) throw new BrujulaError('demo', `Ingress respondió ${status ?? 'sin estado'}`, { status: 409 });
    return { message: 'Aviso firmado aceptado. El cliente aparecerá en Clientes en unos segundos.' };
  });
}

/**
 * Invita a alguien del equipo de MFW (ADR 0025). Solo auditor u operador: un admin no se crea por invitación.
 * No se invita a quien ya tiene rol: una invitación nunca cambia el rol de una cuenta.
 */
export async function inviteStaff(_: unknown, form: FormData): Promise<ActionResult> {
  return run('cuentas.gestionar', async (s) => {
    const f = z.object({ email: z.email().max(254), role: z.enum(INVITABLE_ROLES) })
      .parse({ email: String(form.get('email') ?? '').trim().toLowerCase(), role: form.get('role') });
    const { auth, db, logger } = services();
    const existing = await auth.getUserByEmail(f.email).catch((e: { code?: string }) => {
      if (e.code === 'auth/user-not-found') return null;
      throw e;
    });
    if (existing && roleSchema.safeParse(existing.customClaims?.role).success) {
      throw new BrujulaError('ya_tiene_cuenta', 'Esa persona ya tiene cuenta. Para cambiar su rol, hazlo en Identity Platform.', { status: 409 });
    }
    const { id, token } = await new Invitations(db.fs).create({ email: f.email, role: f.role, actor: s.email });
    logger.info({ action: 'invitacion_creada', invitation: id.slice(0, 12), role: f.role, actor: s.uid }, 'invitación creada');
    const h = headers();
    const origin = `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('x-forwarded-host') ?? h.get('host')}`;
    return {
      message: 'Invitación creada.',
      invitation: { email: f.email, url: `${origin}/invitacion#${token}` },
    };
  });
}

export async function revokeInvitation(_: unknown, form: FormData): Promise<ActionResult> {
  return run('cuentas.gestionar', async (s) => {
    const id = z.string().regex(/^[0-9a-f]{64}$/).parse(form.get('id'));
    const { db, logger } = services();
    if (!(await new Invitations(db.fs).revoke(id, s.email))) {
      throw new BrujulaError('no_pendiente', 'Esa invitación ya no está pendiente', { status: 409 });
    }
    logger.info({ action: 'invitacion_revocada', invitation: id.slice(0, 12), actor: s.uid }, 'invitación revocada');
    return { message: 'Invitación revocada. El enlace ya no sirve.' };
  });
}
