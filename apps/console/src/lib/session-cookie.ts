import { completeDomainJoin } from '@brujula/shared';
import { cookies } from 'next/headers';
import { admit, SESSION_HOURS } from './admission';
import { services } from './server';
import { SESSION_COOKIE, verifySession, type Session } from './session';

/** Solo se canjea un token recién emitido: uno robado y guardado no sirve para abrir sesión. */
const RECENT_LOGIN_SECONDS = 5 * 60;

/** `reintentar`: se acaba de conceder el rol (entrada por dominio) y hace falta un token que lo traiga. */
export type OpenResult = { ok: true; session: Session } | { ok: false; reason: 'rechazada' | 'reintentar' };

/** Canjea un ID token de Identity Platform por la cookie de sesión. */
export async function openSession(idToken: string, idpTenantId: string | null): Promise<OpenResult> {
  const { auth, rt } = services();
  const target = idpTenantId ? auth.tenantManager().authForTenant(idpTenantId) : auth;
  const decoded = await target.verifyIdToken(idToken, true).catch(() => null);
  if (!decoded || Date.now() / 1000 - decoded.auth_time > RECENT_LOGIN_SECONDS) return { ok: false, reason: 'rechazada' };
  const a = admit(decoded);
  if (!a.ok) {
    // Primera sesión de una cuenta creada por dominio: sin rol todavía. Si se cumple todo, recibe `customer_viewer` y
    // el navegador pide un token nuevo, que ya lo trae.
    if (a.reason === 'sin_rol' && idpTenantId && decoded.email) {
      const joined = await completeDomainJoin(services().db, services().accounts, {
        uid: decoded.uid, email: decoded.email, emailVerified: decoded.email_verified === true, idpTenantId,
      });
      if (joined) {
        services().logger.info({ action: 'entrada_por_dominio', customer_id: joined.customerId, uid: decoded.uid, role: 'customer_viewer' }, 'acceso por dominio concedido');
        return { ok: false, reason: 'reintentar' };
      }
    }
    return { ok: false, reason: 'rechazada' };
  }
  const maxAgeMs = SESSION_HOURS[a.level] * 3_600_000;
  const cookie = await target.createSessionCookie(idToken, { expiresIn: maxAgeMs });
  const session = await verifySession(cookie);
  if (!session) return { ok: false, reason: 'rechazada' };
  cookies().set(SESSION_COOKIE, cookie, { httpOnly: true, secure: !rt.isLocal, sameSite: 'lax', path: '/', maxAge: maxAgeMs / 1000 });
  return { ok: true, session };
}

/** Los route handlers no llevan la comprobación de origen que Next hace en las acciones de servidor. */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  try {
    return origin !== null && new URL(origin).host === host;
  } catch {
    return false;
  }
}
