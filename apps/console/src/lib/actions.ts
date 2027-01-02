'use server';

import {
  addDomain, BrujulaError, createCustomer, emailDomain, ensureAccess, isBrujulaError, listDomains, removeDomain, setCustomerStatus, slugFromName, txtValue, verifyDomain,
} from '@brujula/shared';
import { customerIdSchema, customerRoleSchema, PRODUCTS, tenantIdSchema } from '@brujula/shared/domain';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { MASTER_ENTITIES, type MasterEntity } from '@brujula/canonical-model';
import { CATALOG } from '@brujula/shared/catalog';
import { z, ZodError } from 'zod';
import { activeAdmins, changeRole, invitationBlocker, removeMember, restoreMember } from './accounts';
import { addSupport, removeSupport } from './platform-team';
import { INVITABLE_ROLES, Invitations, linkFragment } from './invitations';
import type { Permission } from './permissions';
import { getConnection, getSystem, ownsTenant } from './data';
import { isDemo, services } from './server';
import { SYSTEM_FORMS } from './system-forms';
import { fmtDateTime, plural } from './format';
import { authorize, authorizeCustomer, ForbiddenError, type Session } from './session';

/** Sesión dentro de un cliente: toda acción salvo las de plataforma. */
type Scoped = Session & { customerId: string };

export interface ActionResult {
  ok: boolean;
  message: string;
  /** Secreto del webhook. Se devuelve una sola vez, al registrar el ERP. */
  secret?: { webhook_url: string; webhook_secret: string };
  /** Enlace de invitación. Se devuelve una sola vez, al crearla: el token no se guarda. */
  invitation?: { email: string; url: string };
  /** A dónde ir cuando la acción sale bien (por ejemplo, al sistema recién creado). */
  href?: string;
}

const any = z.looseObject({});
const productSchema = z.enum(PRODUCTS);
const docIdSchema = z.string().min(1).max(700);

/*
 * Aislamiento por cliente (ADR 0026, regla 13). Un id que llega del formulario se comprueba contra el cliente de la
 * sesión antes de llamar a ningún servicio. Lo ajeno responde como lo inexistente: no revela que existe.
 */
const NOT_FOUND = 'No existe o no es de tu cuenta.';

async function ownTenant(s: Scoped, tenantId: string): Promise<string> {
  if (!(await ownsTenant(s.customerId, tenantId))) throw new ForbiddenError(NOT_FOUND);
  return tenantId;
}

type ScopedCollection = 'quarantine' | 'parked' | 'tasks' | 'mappings' | 'failedMessages';
async function ownDoc(s: Scoped, collection: ScopedCollection, id: string): Promise<string> {
  const doc = (await services().db[collection].doc(id).get()).data();
  if (doc?.customer_id !== s.customerId) throw new ForbiddenError(NOT_FOUND);
  return id;
}

/** Comprueba el permiso, ejecuta y traduce los errores. Nada se ejecuta sin pasar por aquí. */
async function run(permission: Permission, fn: (s: Scoped) => Promise<Omit<ActionResult, 'ok'>>): Promise<ActionResult> {
  return guarded(permission, () => authorizeCustomer(permission), fn);
}

/** Las de plataforma: sin cliente en la sesión (C20). */
async function runPlatform(permission: Permission, fn: (s: Session) => Promise<Omit<ActionResult, 'ok'>>): Promise<ActionResult> {
  return guarded(permission, () => authorize(permission), fn);
}

async function guarded<S extends Session>(
  permission: Permission,
  auth: () => Promise<S>,
  fn: (s: S) => Promise<Omit<ActionResult, 'ok'>>,
): Promise<ActionResult> {
  try {
    const session = await auth();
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

/* ── Entregas fallidas ─────────────────────────────────────────────────────────────────────────────────────────── */

export async function replayFailedAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('fallidos.gestionar', async (s) => {
    const id = await ownDoc(s, 'failedMessages', docIdSchema.parse(form.get('id')));
    await services().pipeline.call(any, { path: `/internal/failed/${encodeURIComponent(id)}/replay`, body: { actor: s.email, customer_id: s.customerId } });
    return { message: 'Reenviado. Si vuelve a fallar 10 veces, volverá a aparecer aquí.' };
  });
}

export async function discardFailedAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('fallidos.gestionar', async (s) => {
    const id = await ownDoc(s, 'failedMessages', docIdSchema.parse(form.get('id')));
    await services().pipeline.call(any, { path: `/internal/failed/${encodeURIComponent(id)}/discard`, body: { actor: s.email, customer_id: s.customerId } });
    return { message: 'Descartado. No se volverá a intentar.' };
  });
}

/** Reenvía todo lo pendiente de un destino (o lo que no tiene destino), hasta 100 a la vez. */
export async function replayFailedTargetAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('fallidos.gestionar', async (s) => {
    const target = z.string().max(40).parse(form.get('target') ?? '');
    const snap = await services().db.failedMessages.where('customer_id', '==', s.customerId).where('status', '==', 'pendiente').limit(500).get();
    const ids = snap.docs.filter((d) => (d.data().target_id ?? '') === target && d.data().topic.startsWith('data.')).slice(0, 100).map((d) => d.id);
    let done = 0;
    for (const id of ids) {
      await services().pipeline.call(any, { path: `/internal/failed/${encodeURIComponent(id)}/replay`, body: { actor: s.email, customer_id: s.customerId } });
      done++;
    }
    return { message: done ? `${plural(done, 'mensaje reenviado', 'mensajes reenviados')}.` : 'No había nada pendiente que reenviar.' };
  });
}

export async function discardQuarantine(_: unknown, form: FormData): Promise<ActionResult> {
  return run('cuarentena.gestionar', async (s) => {
    const id = await ownDoc(s, 'quarantine', docIdSchema.parse(form.get('id')));
    await services().pipeline.call(any, { path: `/internal/quarantine/${encodeURIComponent(id)}/discard`, body: { actor: s.email } });
    return { message: 'Registro descartado.' };
  });
}

/** Reproceso en lote (solo `customer_admin`). No aplica correcciones: eso es fase 2. */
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

/** El cliente final de la sesión manda: un `end_client_admin` nunca puede elegir otro; el cliente, solo uno de los suyos. */
async function targetTenant(s: Scoped, form: FormData): Promise<string> {
  return s.tenantId ?? ownTenant(s, tenantIdSchema.parse(form.get('tenant')));
}

async function testConnection(s: Scoped, form: FormData): Promise<{ message: string }> {
  const r = await services().connector.call(z.object({ ok: z.boolean(), error: z.string().nullable(), latency_ms: z.number() }), {
    path: `/internal/tenants/${await targetTenant(s, form)}/erp-connection/test`, body: { actor: s.email },
  });
  if (!r.ok) throw new BrujulaError('erp', r.error ?? 'La conexión ha fallado', { status: 409 });
  return { message: `Conexión correcta en ${r.latency_ms} ms. Permisos de lectura verificados.` };
}
async function rotateKey(s: Scoped, form: FormData): Promise<{ message: string }> {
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

function originOf(): string {
  const h = headers();
  return `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('x-forwarded-host') ?? h.get('host')}`;
}

async function invite(customerId: string, email: string, role: (typeof INVITABLE_ROLES)[number], actor: Session): Promise<Omit<ActionResult, 'ok'>> {
  const { db, logger } = services();
  const { id, token } = await new Invitations(db.fs, customerId).create({ email, role, actor: actor.email });
  logger.info({ action: 'invitacion_creada', invitation: id.slice(0, 12), role, customer_id: customerId, actor: actor.uid }, 'invitación creada');
  return { message: 'Invitación creada.', invitation: { email, url: `${originOf()}/invitacion#${linkFragment(customerId, token)}` } };
}

const inviteForm = (form: FormData) =>
  z.object({ email: z.email().max(254), role: z.enum(INVITABLE_ROLES) }).parse({ email: String(form.get('email') ?? '').trim().toLowerCase(), role: form.get('role') });

/**
 * Invita a alguien al cliente de la sesión (ADR 0028). Puede ser de cualquier dominio (C16), salvo que la plataforma
 * lo haya limitado a los dominios verificados del cliente. Nunca a quien ya entra en otro sitio.
 */
export async function inviteMember(_: unknown, form: FormData): Promise<ActionResult> {
  return run('cuentas.gestionar', async (s) => {
    const f = inviteForm(form);
    const customer = (await services().db.customer(s.customerId).get()).data();
    if (customer?.invite_scope === 'dominios_verificados') {
      const verified = (await listDomains(services().db, s.customerId)).filter((d) => d.status === 'verificado').map((d) => d.domain);
      if (!verified.includes(emailDomain(f.email))) {
        throw new BrujulaError('fuera_de_dominio', 'Este cliente solo admite invitaciones a sus dominios verificados.', { status: 409 });
      }
    }
    const blocker = await invitationBlocker(s.customerId, f.email);
    if (blocker) throw new BrujulaError('ya_tiene_cuenta', blocker, { status: 409 });
    return invite(s.customerId, f.email, f.role, s);
  });
}

export async function revokeInvitation(_: unknown, form: FormData): Promise<ActionResult> {
  return run('cuentas.gestionar', async (s) => {
    const id = z.string().regex(/^[0-9a-f]{64}$/).parse(form.get('id'));
    const { db, logger } = services();
    if (!(await new Invitations(db.fs, s.customerId).revoke(id, s.email))) {
      throw new BrujulaError('no_pendiente', 'Esa invitación ya no está pendiente', { status: 409 });
    }
    logger.info({ action: 'invitacion_revocada', invitation: id.slice(0, 12), customer_id: s.customerId, actor: s.uid }, 'invitación revocada');
    return { message: 'Invitación revocada. El enlace ya no sirve.' };
  });
}

const uidSchema = z.string().min(1).max(128);

export async function changeMemberRole(_: unknown, form: FormData): Promise<ActionResult> {
  return run('cuentas.gestionar', async (s) => {
    const uid = uidSchema.parse(form.get('uid'));
    const role = customerRoleSchema.parse(form.get('role'));
    await changeRole(s.customerId, uid, role, s);
    services().logger.info({ action: 'rol_cambiado', uid, role, customer_id: s.customerId, actor: s.uid }, 'rol cambiado');
    return { message: 'Rol cambiado. Surte efecto en su siguiente acción.' };
  });
}

export async function removeMemberAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('cuentas.gestionar', async (s) => {
    const uid = uidSchema.parse(form.get('uid'));
    await removeMember(s.customerId, uid, s);
    services().logger.info({ action: 'miembro_retirado', uid, customer_id: s.customerId, actor: s.uid }, 'acceso retirado');
    return { message: 'Acceso retirado. Sus sesiones se han cerrado.' };
  });
}

/**
 * Primer administrador de un cliente (§4.3): solo la plataforma y solo si el cliente no tiene ninguno.
 * Después, los usuarios los gestiona el propio cliente.
 */
export async function inviteFirstAdmin(_: unknown, form: FormData): Promise<ActionResult> {
  return runPlatform('plataforma.invitar_admin', async (s) => {
    const customerId = customerIdSchema.parse(form.get('customer'));
    const email = z.email().max(254).parse(String(form.get('email') ?? '').trim().toLowerCase());
    const customer = (await services().db.customer(customerId).get()).data();
    if (!customer?.idp_tenant_id || customer.status !== 'activo') {
      throw new BrujulaError('sin_tenant', 'Ese cliente aún no tiene acceso configurado: configúralo antes en la lista de clientes.', { status: 409 });
    }
    if ((await activeAdmins(customerId)) > 0) {
      throw new BrujulaError('ya_tiene_admin', 'Ese cliente ya tiene administrador: los usuarios los invita él.', { status: 409 });
    }
    const blocker = await invitationBlocker(customerId, email);
    if (blocker) throw new BrujulaError('ya_tiene_cuenta', blocker, { status: 409 });
    return invite(customerId, email, 'customer_admin', s);
  });
}

/* ── Clientes de la plataforma (plan, PR 3) ─────────────────────────────────────────────────────────────────────── */

/** Alta de un cliente con su tenant de acceso. El identificador sale del nombre si no se escribe. */
export async function createCustomerAction(_: unknown, form: FormData): Promise<ActionResult> {
  return runPlatform('plataforma.gestionar_clientes', async (s) => {
    const name = z.string().trim().min(1).max(200).parse(form.get('name'));
    const typed = String(form.get('slug') ?? '').trim().toLowerCase();
    const r = await createCustomer(services().db, services().idp, { name, slug: typed || slugFromName(name) });
    services().logger.info({ action: 'cliente_creado', customer_id: r.customerId, access: r.access, actor: s.uid }, 'cliente creado');
    return {
      message: r.access === 'configurado'
        ? `Cliente creado (${r.customerId}). Ya puedes invitar a su primer administrador.`
        : `Cliente creado (${r.customerId}), pero su acceso no se ha podido configurar. Vuelve a intentarlo desde la lista.`,
    };
  });
}

export async function ensureAccessAction(_: unknown, form: FormData): Promise<ActionResult> {
  return runPlatform('plataforma.gestionar_clientes', async (s) => {
    const customerId = customerIdSchema.parse(form.get('customer'));
    const r = await ensureAccess(services().db, services().idp, customerId);
    services().logger.info({ action: 'acceso_cliente_configurado', customer_id: customerId, result: r, actor: s.uid }, 'acceso del cliente configurado');
    return { message: 'Acceso configurado.' };
  });
}

/** Suspender corta las sesiones del cliente en su siguiente petición; reactivar las deja volver. */
export async function setCustomerStatusAction(_: unknown, form: FormData): Promise<ActionResult> {
  return runPlatform('plataforma.gestionar_clientes', async (s) => {
    const customerId = customerIdSchema.parse(form.get('customer'));
    const status = z.enum(['activo', 'suspendido']).parse(form.get('status'));
    const changed = await setCustomerStatus(services().db, customerId, status);
    if (changed) services().logger.info({ action: status === 'suspendido' ? 'cliente_suspendido' : 'cliente_reactivado', customer_id: customerId, actor: s.uid }, 'estado del cliente cambiado');
    return { message: status === 'suspendido' ? 'Cliente suspendido. Sus sesiones se cortan en la siguiente petición.' : 'Cliente reactivado.' };
  });
}

/* ── Entrada por dominio (§4.4, plan PR 4) ──────────────────────────────────────────────────────────────────────── */

const domainField = (form: FormData): string => String(form.get('domain') ?? '').trim().toLowerCase();

/** Solo la plataforma añade dominios. Devuelve el valor del TXT que el cliente tiene que poner. */
export async function addDomainAction(_: unknown, form: FormData): Promise<ActionResult> {
  return runPlatform('plataforma.gestionar_clientes', async (s) => {
    const customerId = customerIdSchema.parse(form.get('customer'));
    const d = await addDomain(services().db, customerId, domainField(form), s.email);
    services().logger.info({ action: 'dominio_anadido', customer_id: customerId, domain: d.domain, actor: s.uid }, 'dominio añadido');
    return { message: `Dominio añadido. El cliente tiene que crear en ${d.domain} un registro TXT con el valor ${txtValue(d.token)} y después se verifica aquí.` };
  });
}

export async function verifyDomainAction(_: unknown, form: FormData): Promise<ActionResult> {
  return runPlatform('plataforma.gestionar_clientes', async (s) => {
    const customerId = customerIdSchema.parse(form.get('customer'));
    const domain = domainField(form);
    const r = await verifyDomain(services().db, services().txt, customerId, domain);
    services().logger.info({ action: 'dominio_comprobado', customer_id: customerId, domain, result: r, actor: s.uid }, 'dominio comprobado');
    if (r === 'ok') return { message: 'Verificado: el registro TXT está en el dominio.' };
    throw new BrujulaError('sin_verificar', r === 'sin_registro'
      ? 'El registro TXT aún no está, o no tiene el valor exacto. Los cambios de DNS pueden tardar unas horas.'
      : 'No se ha podido consultar el DNS. Vuelve a intentarlo en unos minutos.', { status: 409 });
  });
}

/** Retirar un dominio corta al momento el acceso de quienes entraron por él. */
export async function removeDomainAction(_: unknown, form: FormData): Promise<ActionResult> {
  return runPlatform('plataforma.gestionar_clientes', async (s) => {
    const customerId = customerIdSchema.parse(form.get('customer'));
    const domain = domainField(form);
    const { revoked } = await removeDomain(services().db, services().accounts, customerId, domain);
    services().logger.info({ action: 'dominio_retirado', customer_id: customerId, domain, revoked, actor: s.uid }, 'dominio retirado');
    return { message: revoked ? `Dominio retirado. ${plural(revoked, 'persona ha', 'personas han')} perdido el acceso hasta que un administrador del cliente decida.` : 'Dominio retirado.' };
  });
}

/** La entrada automática la decide el administrador del cliente; para activarla hace falta un dominio verificado. */
export async function setAutoJoinAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('cuentas.gestionar', async (s) => {
    const on = z.enum(['true', 'false']).parse(form.get('enabled')) === 'true';
    const { db, logger } = services();
    if (on && !(await listDomains(db, s.customerId)).some((d) => d.status === 'verificado')) {
      throw new BrujulaError('sin_dominio', 'Hace falta al menos un dominio verificado. Pídeselo a la plataforma.', { status: 409 });
    }
    await db.customer(s.customerId).update({ auto_join: on, updated_at: new Date().toISOString() });
    logger.info({ action: on ? 'entrada_automatica_activada' : 'entrada_automatica_desactivada', customer_id: s.customerId, actor: s.uid }, 'entrada automática cambiada');
    return { message: on ? 'Entrada automática activada: quien tenga email de tus dominios verificados puede pedir acceso como Auditor.' : 'Entrada automática desactivada. Quien ya entró conserva su acceso.' };
  });
}

export async function restoreMemberAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('cuentas.gestionar', async (s) => {
    const uid = uidSchema.parse(form.get('uid'));
    const role = customerRoleSchema.parse(form.get('role'));
    await restoreMember(s.customerId, uid, role, s);
    services().logger.info({ action: 'acceso_devuelto', uid, role, customer_id: s.customerId, actor: s.uid }, 'acceso devuelto');
    return { message: 'Acceso devuelto. Surte efecto en su siguiente entrada.' };
  });
}

/* ── Sistemas de un cliente (plan, PR 6 y 10) ───────────────────────────────────────────────────────────────────── */

/** Quién actúa, con el cliente de su sesión: el orquestador no acepta otro. */
const configActor = (s: { email: string; role: string; customerId: string }) => ({ email: s.email, role: s.role, customer_id: s.customerId });
const systemId = z.string().regex(/^sys_[a-z0-9]{12}$/);
const field = (form: FormData, name: string): string => String(form.get(name) ?? '').trim();

export async function createSystemAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('sistemas.gestionar', async (s) => {
    const type = z.string().parse(form.get('type'));
    const spec = SYSTEM_FORMS[type];
    if (!spec) throw new BrujulaError('no_disponible', 'Ese sistema aún no se puede añadir.', { status: 400 });
    const name = z.string().trim().min(1).max(120).parse(form.get('name'));
    const config = Object.fromEntries(spec.config.map((f) => [f.name, field(form, f.name)]));
    const tenant = field(form, 'tenant');
    const { id } = await services().orchestrator.call(z.object({ id: systemId }), {
      path: '/internal/config/systems',
      body: { actor: configActor(s), type, name, tenant_id: tenant ? await ownTenant(s, tenantIdSchema.parse(tenant)) : null, config },
    });
    return { message: 'Sistema añadido. Ahora guarda su credencial y prueba la conexión.', href: `/sistemas/${id}` };
  });
}

/** La credencial solo viaja hacia el servidor: no se devuelve ni se guarda en la consola. */
export async function setCredentialAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('sistemas.gestionar', async (s) => {
    const id = systemId.parse(form.get('system'));
    const spec = SYSTEM_FORMS[z.string().parse(form.get('type'))];
    if (!spec) throw new BrujulaError('no_disponible', 'Ese sistema no admite credenciales.', { status: 400 });
    const credential = Object.fromEntries(spec.credential.map((f) => [f.name, field(form, f.name)]));
    await services().orchestrator.call(z.object({ expires_at: z.string() }), {
      path: `/internal/config/systems/${id}/credential`, body: { actor: configActor(s), credential },
    });
    const test = await services().orchestrator.call(z.object({ ok: z.boolean(), error: z.string().nullable() }), {
      path: `/internal/config/systems/${id}/test`, body: { actor: configActor(s) },
    });
    return test.ok
      ? { message: 'Credencial guardada y conexión comprobada.' }
      : { message: `Credencial guardada, pero la prueba falló: ${test.error ?? 'sin detalle'}` };
  });
}

export async function testSystemAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('sistemas.gestionar', async (s) => {
    const id = systemId.parse(form.get('system'));
    const r = await services().orchestrator.call(z.object({ ok: z.boolean(), error: z.string().nullable(), latency_ms: z.number() }), {
      path: `/internal/config/systems/${id}/test`, body: { actor: configActor(s) },
    });
    if (!r.ok) throw new BrujulaError('prueba_fallida', r.error ?? 'La prueba ha fallado.', { status: 422 });
    return { message: `Conexión correcta (${r.latency_ms} ms).` };
  });
}

/** La firma de los webhooks de un origen: se enseña una sola vez, con la URL a la que tiene que llamar. */
export async function issueWebhookSecretAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('sistemas.gestionar', async (s) => {
    const id = systemId.parse(form.get('system'));
    const r = await services().orchestrator.call(z.object({ secret: z.string(), previous_until: z.string().nullable() }), {
      path: `/internal/config/systems/${id}/webhook-secret`, body: { actor: configActor(s) },
    });
    const hooks = process.env.HOOKS_PUBLIC_URL ?? process.env.INGRESS_URL ?? '';
    return {
      message: r.previous_until
        ? `Firma nueva generada. La anterior sigue valiendo hasta el ${fmtDateTime(r.previous_until)}.`
        : 'Firma generada.',
      secret: { webhook_url: `${hooks}/hooks/source/${id}`, webhook_secret: r.secret },
    };
  });
}

/* ── Conexiones configuradas (plan, PR 10) ──────────────────────────────────────────────────────────────────────── */

const connectionId = z.string().regex(/^con_[a-z0-9]{12}$/);
const revOf = (form: FormData): number => z.coerce.number().int().nonnegative().parse(form.get('rev'));
const revResult = z.object({ rev: z.number() }).passthrough();

export async function createConnectionAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('conexiones.editar', async (s) => {
    const name = z.string().trim().min(1).max(120).parse(form.get('name'));
    const source = await getSystem(s.customerId, systemId.parse(form.get('source')));
    if (!source) throw new ForbiddenError(NOT_FOUND);
    const { id } = await services().orchestrator.call(z.object({ id: connectionId }), {
      path: '/internal/config/connections',
      body: { actor: configActor(s), tenant_id: source.owner.tenant_id, name, source_system_id: source.id },
    });
    return { message: 'Conexión creada. Elige ahora sus destinos y qué les envía.', href: `/conexiones/${id}` };
  });
}

export async function saveDraftAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('conexiones.editar', async (s) => {
    const id = connectionId.parse(form.get('connection'));
    let spec: unknown;
    try {
      spec = JSON.parse(String(form.get('spec') ?? ''));
    } catch {
      throw new BrujulaError('no_valido', 'El borrador no se pudo leer. Recarga la página.', { status: 400 });
    }
    await services().orchestrator.call(revResult, {
      path: `/internal/config/connections/${id}/draft`, body: { actor: configActor(s), rev: revOf(form), spec: signDecisions(spec, s.email) },
    });
    return { message: 'Borrador guardado. Valídalo para poder publicarlo.', href: `/conexiones/${id}` };
  });
}

/** Quien guarda firma los campos del mapping que ha aprobado o rechazado en el editor (llegan sin `decided_by`). */
function signDecisions(spec: unknown, email: string): unknown {
  const parsed = z.looseObject({ targets: z.array(z.looseObject({ objects: z.array(z.looseObject({ mapping: z.array(z.looseObject({})).optional() })) })) }).safeParse(spec);
  if (!parsed.success) return spec;
  return {
    ...parsed.data,
    targets: parsed.data.targets.map((t) => ({
      ...t,
      objects: t.objects.map((o) => ({
        ...o,
        mapping: (o.mapping ?? []).map((m) => (m.status !== 'propuesto' && !m.decided_by ? { ...m, decided_by: email } : m)),
      })),
    })),
  };
}

const masterEntity = z.enum(MASTER_ENTITIES);
const draftMapping = z.object({ source: z.string(), canonical: z.string(), status: z.string(), confidence: z.number().optional(), decided_by: z.string().nullable().optional() });
const draftSpec = z.looseObject({
  targets: z.array(z.looseObject({ system_id: z.string(), target_id: z.string(), objects: z.array(z.looseObject({
    entity: z.string(), fields: z.array(z.string()), filters: z.array(z.unknown()).default([]), mapping: z.array(draftMapping).default([]),
  })) })).default([]),
});

/** La conexión del cliente de la sesión y la versión que se edita (borrador o, si no hay, la publicada). */
async function editableSpec(s: Scoped, form: FormData) {
  const id = connectionId.parse(form.get('connection'));
  const detail = await getConnection(s.customerId, id);
  if (!detail) throw new ForbiddenError(NOT_FOUND);
  const c = detail.connection;
  const base = detail.versions.find((v) => v.n === c.draft_version) ?? detail.versions.find((v) => v.n === c.published_version) ?? null;
  if (!base) throw new BrujulaError('conflicto', 'Guarda antes un borrador con algún destino.', { status: 409 });
  return { id, c, spec: draftSpec.parse(base.spec) };
}

/** Producto de API de un sistema destino del cliente, o `null` si se entrega con tareas manuales. */
async function apiProductOf(s: Scoped, systemId: string): Promise<'avocat' | 'norte' | null> {
  const sys = await getSystem(s.customerId, systemId);
  if (!sys) throw new ForbiddenError(NOT_FOUND);
  const product = CATALOG.find((e) => e.type === sys.type)?.product;
  return product === 'avocat' || product === 'norte' ? product : null;
}

const sampleResult = z.object({
  samples: z.record(z.string(), z.unknown()),
  records: z.array(z.object({ source_id: z.number(), key: z.string(), version: z.number(), raw: z.record(z.string(), z.unknown()) })),
});

/**
 * Propuestas de la IA para los campos propios (`x_*`) del origen (plan, PR 10). A la IA solo llegan nombres de campo
 * y ejemplos enmascarados (regla 10). Las seguras entran aprobadas; el resto, propuestas para aprobar en el editor.
 */
export async function proposeMappingAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('conexiones.editar', async (s) => {
    const { id, c, spec } = await editableSpec(s, form);
    const entity = masterEntity.parse(form.get('entity'));
    const objects = spec.targets.flatMap((t) => t.objects.filter((o) => o.entity === entity).map((o) => ({ t, o })));
    if (!objects.length) throw new BrujulaError('no_valido', 'Ningún destino recibe este objeto todavía.', { status: 400 });
    const products = [...new Set((await Promise.all(objects.map(({ t }) => apiProductOf(s, t.system_id)))).filter((p) => p !== null))];
    const { samples } = await services().connector.call(sampleResult, {
      path: `/internal/systems/${c.source_system_id}/sample`, body: { customer_id: s.customerId, tenant_id: c.tenant_id, entity, limit: 1 },
    });
    const taken = objects.flatMap(({ o }) => o.mapping.filter((m) => m.status !== 'rechazado').map((m) => m.canonical));
    const { proposals } = await services().pipeline.call(
      z.object({ proposals: z.array(z.object({ source: z.string(), canonical: z.string(), confidence: z.number(), status: z.enum(['aprobado', 'propuesto']) })) }),
      { path: '/internal/mappings/propose', body: { entity, samples, products, taken } },
    );
    if (!proposals.length) return { message: Object.keys(samples).length ? 'La IA no ha encontrado nada nuevo que proponer.' : 'El origen no tiene campos propios (x_) en este objeto.' };
    const root = (path: string): string => path.split('.')[0] ?? path;
    const next = {
      ...spec,
      targets: spec.targets.map((t) => ({
        ...t,
        objects: t.objects.map((o) => {
          if (o.entity !== entity) return o;
          const add = proposals
            .filter((p) => o.fields.includes(root(p.canonical)) && !o.mapping.some((m) => m.source === p.source || m.canonical === p.canonical))
            .map((p) => ({ ...p, decided_by: p.status === 'aprobado' ? 'sistema' : null }));
          return { ...o, mapping: [...o.mapping, ...add] };
        }),
      })),
    };
    await services().orchestrator.call(revResult, {
      path: `/internal/config/connections/${id}/draft`, body: { actor: configActor(s), rev: revOf(form), spec: next },
    });
    const auto = proposals.filter((p) => p.status === 'aprobado').length;
    return {
      message: `${plural(proposals.length, 'propuesta', 'propuestas')} de la IA${auto ? `, ${auto} aprobada${auto === 1 ? '' : 's'} por su confianza` : ''}. Revísalas antes de validar.`,
      href: `/conexiones/${id}`,
    };
  });
}

export interface SimulationState {
  ok: boolean;
  message: string;
  entity?: MasterEntity;
  rows?: { key: string; cause: string | null; targets: { target_id: string; outcome: 'se_envia' | 'filtrado' | 'cuarentena' | 'tarea_manual'; cause: string | null; fields: string[] }[] }[];
}

/**
 * Simula la versión que se edita con unos registros reales del origen, sin escribir ni entregar nada (plan, PR 10).
 * Lo que vuelve son resultados, causas y nombres de campo; los valores no salen del servidor.
 */
export async function simulateConnectionAction(_: unknown, form: FormData): Promise<SimulationState> {
  let rows: SimulationState['rows'];
  let entity: MasterEntity | undefined;
  const r = await run('conexiones.editar', async (s) => {
    const { c, spec } = await editableSpec(s, form);
    entity = masterEntity.parse(form.get('entity'));
    const e = entity;
    const targets = spec.targets.flatMap((t) => t.objects.filter((o) => o.entity === e).map((o) => ({
      target_id: t.target_id, system_id: t.system_id, fields: o.fields, filters: o.filters, mapping: o.mapping,
    })));
    if (!targets.length) throw new BrujulaError('no_valido', 'Ningún destino recibe este objeto todavía.', { status: 400 });
    const { records } = await services().connector.call(sampleResult, {
      path: `/internal/systems/${c.source_system_id}/sample`, body: { customer_id: s.customerId, tenant_id: c.tenant_id, entity: e, limit: 5 },
    });
    if (!records.length) return { message: 'El origen no tiene registros de este objeto.' };
    const out = await services().pipeline.call(z.object({ rows: z.array(z.object({
      key: z.string(), cause: z.string().nullable(),
      targets: z.array(z.object({ target_id: z.string(), outcome: z.enum(['se_envia', 'filtrado', 'cuarentena', 'tarea_manual']), cause: z.string().nullable(), fields: z.array(z.string()) })),
    })) }), { path: '/internal/simulate', body: { customer_id: s.customerId, tenant_id: c.tenant_id, entity: e, records, targets } });
    rows = out.rows;
    return { message: `Simulación con ${plural(records.length, 'registro', 'registros')} del origen. No se ha enviado nada.` };
  });
  return { ...r, ...(r.ok && rows ? { rows, entity } : {}) };
}

/* ── Paridad con la v1 (plan, PR 8) ─────────────────────────────────────────────────────────────────────────────── */

/** Crea la conexión que hace lo mismo que la v1 para este cliente final, en borrador. */
export async function v1TemplateAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('conexiones.editar', async (s) => {
    const tenant = await ownTenant(s, tenantIdSchema.parse(form.get('tenant')));
    const { id } = await services().orchestrator.call(z.object({ id: connectionId }).passthrough(), {
      path: `/internal/config/tenants/${tenant}/v1-template`, body: { actor: configActor(s) },
    });
    return { message: 'Conexión preparada. Revísala, valídala y publícala; después comprueba la paridad.', href: `/conexiones/${id}` };
  });
}

/**
 * Lee unos registros con la conexión ERP de la v1 y los pasa por las dos rutas. El resultado lo guarda el pipeline;
 * aquí solo se enseña el resumen, con nombres de campo y nunca valores.
 */
export async function checkParityAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('conexiones.editar', async (s) => {
    const tenant = await ownTenant(s, tenantIdSchema.parse(form.get('tenant')));
    const id = connectionId.parse(form.get('connection'));
    const detail = await getConnection(s.customerId, id);
    if (!detail || detail.connection.tenant_id !== tenant) throw new ForbiddenError(NOT_FOUND);
    const published = detail.versions.find((v) => v.n === detail.connection.published_version);
    if (!published) throw new BrujulaError('conflicto', 'Publica antes la conexión.', { status: 409 });
    const entities = [...new Set(published.spec.targets.flatMap((t) => t.objects.map((o) => o.entity)))];
    const samples: Record<string, unknown[]> = {};
    for (const entity of entities) {
      const { records } = await services().connector.call(z.object({ records: z.array(z.looseObject({})) }), {
        path: `/internal/tenants/${tenant}/erp-connection/sample`, body: { customer_id: s.customerId, entity, limit: 20 },
      });
      samples[entity] = records;
    }
    const r = await services().pipeline.call(
      z.object({ ok: z.boolean(), version: z.number(), records: z.number(), differences: z.array(z.object({ entity: z.string(), key: z.string(), product: z.string(), kind: z.string(), fields: z.array(z.string()) })) }),
      { path: '/internal/parity', body: { actor: s.email, customer_id: s.customerId, tenant_id: tenant, connection_id: id, samples } },
    );
    if (!r.records) return { message: 'No hay registros en el ERP con los que comparar.' };
    if (r.ok) return { message: `Igual que la v1 en ${plural(r.records, 'registro', 'registros')}. Ya puedes usar la versión ${r.version}.` };
    const KIND: Record<string, string> = { solo_v1: 'la conexión no lo entregaría', solo_conexion: 'la v1 no lo entregaría', cuarentena: 'cambia si va a cuarentena', campos: 'cambian' };
    const first = r.differences.slice(0, 3).map((d) => `${d.key} a ${d.product}: ${KIND[d.kind] ?? d.kind}${d.fields.length ? ` ${d.fields.join(', ')}` : ''}`);
    // Con diferencias, la acción sale como no superada: el mensaje se pinta como error y no se puede cambiar de ruta.
    throw new BrujulaError('sin_paridad', `${plural(r.differences.length, 'diferencia', 'diferencias')} en ${plural(r.records, 'registro', 'registros')}. ${first.join('; ')}.`, { status: 409 });
  });
}

/** Pasa el cliente final a la conexión, o lo devuelve a la v1. El orquestador exige paridad comprobada para pasar. */
export async function setRoutingAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('conexiones.publicar', async (s) => {
    const tenant = await ownTenant(s, tenantIdSchema.parse(form.get('tenant')));
    const raw = String(form.get('connection') ?? '');
    const target = raw ? connectionId.parse(raw) : null;
    await services().orchestrator.call(any, { path: `/internal/config/tenants/${tenant}/routing`, body: { actor: configActor(s), connection_id: target } });
    return { message: target ? 'Hecho: sus datos van ya por la conexión.' : 'Hecho: sus datos vuelven a la ruta de la v1.' };
  });
}

export async function validateConnectionAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('conexiones.editar', async (s) => {
    const id = connectionId.parse(form.get('connection'));
    const r = await services().orchestrator.call(z.object({ ok: z.boolean(), findings: z.array(z.object({ level: z.string() }).passthrough()) }).passthrough(), {
      path: `/internal/config/connections/${id}/validate`, body: { actor: configActor(s), rev: revOf(form) },
    });
    const errors = r.findings.filter((f) => f.level === 'error').length;
    return {
      message: r.ok ? 'Validada: lista para publicar.' : `${plural(errors, 'problema', 'problemas')} por resolver: revisa la lista.`,
      href: `/conexiones/${id}`,
    };
  });
}

export async function publishConnectionAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('conexiones.publicar', async (s) => {
    const id = connectionId.parse(form.get('connection'));
    const r = await services().orchestrator.call(z.object({ version: z.number() }).passthrough(), {
      path: `/internal/config/connections/${id}/publish`, body: { actor: configActor(s), rev: revOf(form) },
    });
    return { message: `Versión ${r.version} publicada. Lo que llegue desde ahora se entrega con ella.`, href: `/conexiones/${id}` };
  });
}

export async function rollbackConnectionAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('conexiones.publicar', async (s) => {
    const id = connectionId.parse(form.get('connection'));
    const r = await services().orchestrator.call(z.object({ version: z.number() }).passthrough(), {
      path: `/internal/config/connections/${id}/rollback`, body: { actor: configActor(s), rev: revOf(form) },
    });
    return { message: `Vuelta a la versión ${r.version}.`, href: `/conexiones/${id}` };
  });
}

export async function setConnectionActiveAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('conexiones.publicar', async (s) => {
    const id = connectionId.parse(form.get('connection'));
    const active = form.get('active') === 'true';
    await services().orchestrator.call(revResult, {
      path: `/internal/config/connections/${id}/active`, body: { actor: configActor(s), rev: revOf(form), active },
    });
    return { message: active ? 'Conexión activada.' : 'Conexión desactivada: no se entrega nada hasta que la actives.', href: `/conexiones/${id}` };
  });
}

export async function setTargetEnabledAction(_: unknown, form: FormData): Promise<ActionResult> {
  return run('conexiones.operar', async (s) => {
    const id = connectionId.parse(form.get('connection'));
    const target = z.string().regex(/^[a-z0-9][a-z0-9_-]{1,39}$/).parse(form.get('target'));
    const enabled = form.get('enabled') === 'true';
    await services().orchestrator.call(z.object({ enabled: z.boolean() }).passthrough(), {
      path: `/internal/config/connections/${id}/targets/${target}`, body: { actor: configActor(s), enabled },
    });
    return { message: enabled ? 'Destino activado.' : 'Destino en pausa: no recibe nada hasta que lo actives.', href: `/conexiones/${id}` };
  });
}

/* ── Equipo de la plataforma (plan, PR 12) ──────────────────────────────────────────────────────────────────────── */

/** Da el papel de soporte, de solo lectura, a un email. Entra por /login con su enlace, como el propietario. */
export async function addSupportAction(_: unknown, form: FormData): Promise<ActionResult> {
  return runPlatform('plataforma.gestionar_equipo', async (s) => {
    const email = z.email().max(254).parse(String(form.get('email') ?? '').trim().toLowerCase());
    const r = await addSupport(services().db, services().auth, email);
    services().logger.info({ action: 'soporte_anadido', actor: s.uid, result: r }, 'soporte de la plataforma añadido');
    return { message: r === 'ya_era' ? 'Ese email ya era de soporte.' : 'Añadido al soporte. Ya puede entrar desde la página de acceso con su email.' };
  });
}

/** Retira a alguien del soporte: pierde la sesión al momento y su cuenta se borra. */
export async function removeSupportAction(_: unknown, form: FormData): Promise<ActionResult> {
  const r = await runPlatform('plataforma.gestionar_equipo', async (s) => {
    const uid = z.string().min(1).max(128).parse(form.get('uid'));
    await removeSupport(services().db, services().auth, uid);
    services().logger.info({ action: 'soporte_retirado', actor: s.uid }, 'soporte de la plataforma retirado');
    return { message: 'Retirado del soporte. Ha perdido el acceso.' };
  });
  // La fila desaparece con su formulario y su mensaje: el aviso lo pone la página, a la que se vuelve desde el servidor.
  if (r.ok) redirect(`/plataforma/equipo?retirado=${Date.now()}`);
  return r;
}
