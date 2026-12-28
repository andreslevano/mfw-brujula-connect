import { BrujulaError, identityOf, listMembers, memberSchema, membersOf, releaseIdentity, reserveIdentity, type Member } from '@brujula/shared';
import type { CustomerRole } from '@brujula/shared/domain';
import type { Invitation } from './invitations';
import { services } from './server';

/**
 * Cuentas de los clientes (ADR 0028). Viven en el tenant de Identity Platform del cliente, con los claims `role` y
 * `customer_id`, y se apuntan en `customers/{id}/members` para listarlas y retirarlas sin recorrer Identity Platform.
 * Cambiar un rol o retirar a alguien revoca sus sesiones: surte efecto en su siguiente petición.
 */

async function tenantAuth(customerId: string) {
  const { auth, db } = services();
  const customer = (await db.customer(customerId).get()).data();
  if (!customer?.idp_tenant_id || customer.status !== 'activo') return null;
  return { auth: auth.tenantManager().authForTenant(customer.idp_tenant_id), idpTenantId: customer.idp_tenant_id };
}

export type AcceptResult = { ok: true; result: 'creada' | 'sin_cambios'; idpTenantId: string } | { ok: false; result: 'ocupada' | 'sin_tenant' };

/**
 * Crea la cuenta de una invitación ya reclamada.
 * - Si el email tiene identidad en otro sitio, no se crea nada: un email, una identidad.
 * - Si ya es miembro activo con rol, no se toca: una invitación nunca cambia el rol de nadie.
 * - Si fue retirado, vuelve con el rol de la invitación.
 */
export async function acceptInvitation(inv: Invitation): Promise<AcceptResult> {
  const { db } = services();
  const t = await tenantAuth(inv.customer_id);
  if (!t) return { ok: false, result: 'sin_tenant' };
  const place = { level: 'cliente', customerId: inv.customer_id } as const;
  const reserved = await reserveIdentity(db, inv.email, place);
  if (reserved === 'ocupada') return { ok: false, result: 'ocupada' };
  try {
    const existing = await t.auth.getUserByEmail(inv.email).catch((e: { code?: string }) => {
      if (e.code === 'auth/user-not-found') return null;
      throw e;
    });
    const member = existing ? (await membersOf(db, inv.customer_id).doc(existing.uid).get()).data() : undefined;
    if (existing && !existing.disabled && member?.status === 'activo') return { ok: true, result: 'sin_cambios', idpTenantId: t.idpTenantId };

    const user = existing ?? (await t.auth.createUser({ email: inv.email }));
    if (user.disabled) await t.auth.updateUser(user.uid, { disabled: false });
    await t.auth.setCustomUserClaims(user.uid, { role: inv.role, customer_id: inv.customer_id });
    await t.auth.revokeRefreshTokens(user.uid);
    const now = new Date().toISOString();
    const doc: Member = { email: inv.email, role: inv.role, via: 'invitacion', status: 'activo', domain: null, joined_at: now, updated_at: now, updated_by: inv.created_by };
    await membersOf(db, inv.customer_id).doc(user.uid).set(doc);
    return { ok: true, result: 'creada', idpTenantId: t.idpTenantId };
  } catch (err) {
    if (reserved === 'nueva') await releaseIdentity(db, inv.email, place).catch(() => undefined);
    throw err;
  }
}

/** Para no invitar a quien ya entra en otro sitio, ni dos veces a quien ya es miembro. */
export async function invitationBlocker(customerId: string, email: string): Promise<string | null> {
  const identity = await identityOf(services().db, email);
  if (!identity) return null;
  if (identity.level !== 'cliente' || identity.customer_id !== customerId) return 'Ese email ya tiene acceso a Brújula por otra vía. Una persona solo puede tener una cuenta.';
  const member = (await listMembers(services().db, customerId)).find((m) => m.email === email);
  return member?.status === 'activo' ? 'Esa persona ya es miembro. Para cambiar su rol, hazlo en la lista de miembros.' : null;
}

export async function activeAdmins(customerId: string): Promise<number> {
  return (await listMembers(services().db, customerId)).filter((m) => m.status === 'activo' && m.role === 'customer_admin').length;
}

async function memberOrFail(customerId: string, uid: string, statuses: Member['status'][] = ['activo']): Promise<Member> {
  const parsed = memberSchema.safeParse((await membersOf(services().db, customerId).doc(uid).get()).data());
  if (!parsed.success || !statuses.includes(parsed.data.status)) throw new BrujulaError('no_miembro', 'No existe o no es de tu cuenta.', { status: 404 });
  return parsed.data;
}

/** Nadie se cambia a sí mismo y siempre queda al menos un administrador. */
async function guard(customerId: string, uid: string, actorUid: string, leavesAdmin: boolean): Promise<Member> {
  if (uid === actorUid) throw new BrujulaError('a_si_mismo', 'No puedes cambiar tu propia cuenta. Pídeselo a otro administrador.', { status: 409 });
  const m = await memberOrFail(customerId, uid);
  if (m.role === 'customer_admin' && leavesAdmin && (await activeAdmins(customerId)) <= 1) {
    throw new BrujulaError('ultimo_admin', 'Es el único administrador: antes nombra a otro.', { status: 409 });
  }
  return m;
}

export async function changeRole(customerId: string, uid: string, role: CustomerRole, actor: { uid: string; email: string }): Promise<void> {
  await guard(customerId, uid, actor.uid, role !== 'customer_admin');
  const t = await tenantAuth(customerId);
  if (!t) throw new BrujulaError('sin_tenant', 'Este cliente aún no tiene acceso configurado.', { status: 409 });
  await t.auth.setCustomUserClaims(uid, { role, customer_id: customerId });
  await t.auth.revokeRefreshTokens(uid);
  await membersOf(services().db, customerId).doc(uid).update({ role, updated_at: new Date().toISOString(), updated_by: actor.email });
}

/**
 * Retira el acceso: desactiva la cuenta y revoca sus sesiones. La identidad se conserva: el email sigue siendo de este
 * cliente, y volver a invitarle reactiva la misma cuenta.
 */
export async function removeMember(customerId: string, uid: string, actor: { uid: string; email: string }): Promise<void> {
  const m = await memberOrFail(customerId, uid, ['activo', 'sin_acceso']);
  if (m.status === 'activo') await guard(customerId, uid, actor.uid, true);
  const t = await tenantAuth(customerId);
  if (!t) throw new BrujulaError('sin_tenant', 'Este cliente aún no tiene acceso configurado.', { status: 409 });
  await t.auth.updateUser(uid, { disabled: true });
  await t.auth.revokeRefreshTokens(uid);
  await membersOf(services().db, customerId).doc(uid).update({ status: 'retirado', updated_at: new Date().toISOString(), updated_by: actor.email });
}

/**
 * Devuelve el acceso a quien entró por un dominio que se ha retirado (§4.4, punto 7). Lo decide un administrador, con
 * el rol que elija; desde entonces es un miembro más, sin depender del dominio.
 */
export async function restoreMember(customerId: string, uid: string, role: CustomerRole, actor: { uid: string; email: string }): Promise<void> {
  if (uid === actor.uid) throw new BrujulaError('a_si_mismo', 'No puedes cambiar tu propia cuenta. Pídeselo a otro administrador.', { status: 409 });
  await memberOrFail(customerId, uid, ['sin_acceso']);
  const t = await tenantAuth(customerId);
  if (!t) throw new BrujulaError('sin_tenant', 'Este cliente aún no tiene acceso configurado.', { status: 409 });
  await t.auth.setCustomUserClaims(uid, { role, customer_id: customerId });
  await t.auth.revokeRefreshTokens(uid);
  await membersOf(services().db, customerId).doc(uid).update({ role, status: 'activo', domain: null, updated_at: new Date().toISOString(), updated_by: actor.email });
}
