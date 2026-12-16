import { MFW_CUSTOMER_ID, roleSchema, tenantIdSchema, type Role } from '@brujula/shared/domain';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { can, type Permission } from './permissions';
import { services } from './server';

/** Firebase Hosting solo reenvía a Cloud Run la cookie llamada `__session`. */
export const SESSION_COOKIE = '__session';
export const SESSION_HOURS = 8;

export interface Session {
  uid: string;
  email: string;
  role: Role;
  /** Solo en `client_admin`: el único cliente final que puede ver. */
  tenantId: string | null;
  /** Cliente cuyos datos ve la sesión (ADR 0026). Toda lectura y acción de la consola se limita a él. */
  customerId: string;
}

/** Lee el tenant de Identity Platform sin verificar: solo sirve para elegir con quién verificar la cookie. */
function idpTenantOf(jwt: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString('utf8')) as { firebase?: { tenant?: unknown } };
    return typeof payload.firebase?.tenant === 'string' ? payload.firebase.tenant : null;
  } catch {
    return null;
  }
}

export async function verifySession(cookie: string | undefined): Promise<Session | null> {
  if (!cookie) return null;
  const { auth, db } = services();
  const idp = idpTenantOf(cookie);
  try {
    const verifier = idp ? auth.tenantManager().authForTenant(idp) : auth;
    // `true`: comprueba en cada petición que la sesión no se ha revocado ni el usuario está desactivado.
    const token = await verifier.verifySessionCookie(cookie, true);
    const role = roleSchema.safeParse(token.role);
    if (!role.success) return null;
    const base = { uid: token.uid, email: token.email ?? '', role: role.data };
    // El personal de MFW es, hasta que lleguen los roles por cliente, personal de MobilityForWork.
    if (role.data !== 'client_admin') return idp ? null : { ...base, tenantId: null, customerId: MFW_CUSTOMER_ID };

    const tenantId = tenantIdSchema.safeParse(token.brujula_tenant_id);
    if (!tenantId.success || !idp) return null;
    const tenant = await db.activeTenant(tenantId.data);
    // El claim tiene que coincidir con el tenant de Identity Platform que consta en Firestore.
    return tenant?.idp_tenant_id === idp ? { ...base, tenantId: tenantId.data, customerId: tenant.customer_id } : null;
  } catch {
    return null;
  }
}

export const getSession = cache((): Promise<Session | null> => verifySession(cookies().get(SESSION_COOKIE)?.value));

export async function requireStaff(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect('/login');
  if (!can(s.role, 'consola.ver')) redirect('/portal');
  return s;
}

export async function requireClient(): Promise<Session & { tenantId: string }> {
  const s = await getSession();
  if (!s) redirect('/login');
  if (s.role !== 'client_admin' || !s.tenantId) redirect('/resumen');
  return { ...s, tenantId: s.tenantId };
}

export class ForbiddenError extends Error {}

/** Primera línea de toda acción de servidor. */
export async function authorize(permission: Permission): Promise<Session> {
  const s = await getSession();
  if (!s || !can(s.role, permission)) throw new ForbiddenError('No tienes permiso para hacer esto');
  return s;
}
