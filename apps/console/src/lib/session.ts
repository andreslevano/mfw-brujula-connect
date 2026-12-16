import { customerIdSchema, tenantIdSchema, type Level, type Role } from '@brujula/shared/domain';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { admit } from './admission';
import { can, type Permission } from './permissions';
import { services } from './server';

/** Firebase Hosting solo reenvía a Cloud Run la cookie llamada `__session`. */
export const SESSION_COOKIE = '__session';

export interface Session {
  uid: string;
  email: string;
  role: Role;
  level: Level;
  /** Solo en el portal: el único cliente final que puede ver. */
  tenantId: string | null;
  /** Cliente cuyos datos ve la sesión (ADR 0026). `null` en plataforma, que no entra en ningún cliente. */
  customerId: string | null;
  customerName: string | null;
}
export type CustomerSession = Session & { customerId: string; customerName: string };

/** Lee el tenant de Identity Platform sin verificar: solo sirve para elegir con quién verificar la cookie. */
function idpTenantOf(jwt: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString('utf8')) as { firebase?: { tenant?: unknown } };
    return typeof payload.firebase?.tenant === 'string' ? payload.firebase.tenant : null;
  } catch {
    return null;
  }
}

/**
 * En cada petición (ADR 0027):
 * - la cookie es válida, no se ha revocado y la cuenta no está desactivada;
 * - el rol corresponde al nivel del token;
 * - en cliente, el `customer_id` del claim es el dueño de ese tenant de Identity Platform y no está suspendido;
 * - en portal, el cliente final es de ese tenant y su cliente no está suspendido.
 */
export async function verifySession(cookie: string | undefined): Promise<Session | null> {
  if (!cookie) return null;
  const { auth, db } = services();
  const idp = idpTenantOf(cookie);
  try {
    const verifier = idp ? auth.tenantManager().authForTenant(idp) : auth;
    // `true`: comprueba que la sesión no se ha revocado ni el usuario está desactivado.
    const token = await verifier.verifySessionCookie(cookie, true);
    const a = admit(token as Parameters<typeof admit>[0], { requireTotp: false });
    if (!a.ok) return null;
    const base = { uid: token.uid, email: token.email ?? '', role: a.role, level: a.level };
    if (a.level === 'plataforma') return { ...base, tenantId: null, customerId: null, customerName: null };

    if (a.level === 'cliente') {
      const customerId = customerIdSchema.safeParse(token.customer_id);
      if (!customerId.success) return null;
      const customer = (await db.customer(customerId.data).get()).data();
      if (!customer || customer.idp_tenant_id !== idp || customer.status !== 'activo') return null;
      return { ...base, tenantId: null, customerId: customerId.data, customerName: customer.name };
    }

    const tenantId = tenantIdSchema.safeParse(token.brujula_tenant_id);
    if (!tenantId.success) return null;
    const tenant = await db.activeTenant(tenantId.data);
    if (tenant?.idp_tenant_id !== idp) return null;
    const customer = (await db.customer(tenant.customer_id).get()).data();
    if (customer?.status !== 'activo') return null;
    return { ...base, tenantId: tenantId.data, customerId: tenant.customer_id, customerName: customer.name };
  } catch {
    return null;
  }
}

export const getSession = cache((): Promise<Session | null> => verifySession(cookies().get(SESSION_COOKIE)?.value));

/** A dónde va cada nivel al entrar. */
export const HOME: Record<Level, string> = { plataforma: '/plataforma', cliente: '/resumen', portal: '/portal' };

/** Páginas de la consola de un cliente. */
export async function requireCustomer(): Promise<CustomerSession> {
  const s = await getSession();
  if (!s) redirect('/login');
  if (s.level !== 'cliente' || !s.customerId || !s.customerName || !can(s.role, 'consola.ver')) redirect(HOME[s.level]);
  return { ...s, customerId: s.customerId, customerName: s.customerName };
}

export async function requirePlatform(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect('/login');
  if (!can(s.role, 'plataforma.ver')) redirect(HOME[s.level]);
  return s;
}

export async function requireClient(): Promise<Session & { tenantId: string; customerId: string }> {
  const s = await getSession();
  if (!s) redirect('/login');
  if (s.level !== 'portal' || !s.tenantId || !s.customerId) redirect(HOME[s.level]);
  return { ...s, tenantId: s.tenantId, customerId: s.customerId };
}

export class ForbiddenError extends Error {}

/** Primera línea de toda acción de servidor. */
export async function authorize(permission: Permission): Promise<Session> {
  const s = await getSession();
  if (!s || !can(s.role, permission)) throw new ForbiddenError('No tienes permiso para hacer esto');
  return s;
}

/** Para las acciones dentro de un cliente: además del permiso, la sesión tiene que estar en un cliente. */
export async function authorizeCustomer(permission: Permission): Promise<Session & { customerId: string }> {
  const s = await authorize(permission);
  if (!s.customerId) throw new ForbiddenError('No tienes permiso para hacer esto');
  return { ...s, customerId: s.customerId };
}
