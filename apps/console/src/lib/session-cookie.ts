import { cookies } from 'next/headers';
import { services } from './server';
import { SESSION_COOKIE, SESSION_HOURS, verifySession, type Session } from './session';

const MAX_AGE_MS = SESSION_HOURS * 3_600_000;
/** Solo se canjea un token recién emitido: uno robado y guardado no sirve para abrir sesión. */
const RECENT_LOGIN_SECONDS = 5 * 60;

/** Canjea un ID token de Identity Platform por la cookie de sesión. */
export async function openSession(idToken: string, idpTenantId: string | null): Promise<Session | null> {
  const { auth, rt } = services();
  const target = idpTenantId ? auth.tenantManager().authForTenant(idpTenantId) : auth;
  const decoded = await target.verifyIdToken(idToken, true).catch(() => null);
  if (!decoded || Date.now() / 1000 - decoded.auth_time > RECENT_LOGIN_SECONDS) return null;
  const cookie = await target.createSessionCookie(idToken, { expiresIn: MAX_AGE_MS });
  const session = await verifySession(cookie);
  if (!session) return null;
  cookies().set(SESSION_COOKIE, cookie, { httpOnly: true, secure: !rt.isLocal, sameSite: 'lax', path: '/', maxAge: MAX_AGE_MS / 1000 });
  return session;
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
