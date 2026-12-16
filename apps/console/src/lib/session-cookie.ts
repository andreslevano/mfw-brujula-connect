import { cookies } from 'next/headers';
import { admit, SESSION_HOURS } from './admission';
import { services } from './server';
import { SESSION_COOKIE, verifySession, type Session } from './session';

/** Solo se canjea un token recién emitido: uno robado y guardado no sirve para abrir sesión. */
const RECENT_LOGIN_SECONDS = 5 * 60;

/**
 * El emulador no admite TOTP (prueba C12): en local no se exige. `loadRuntime` impide que `isLocal` valga en prd, y
 * además hace falta el emulador de Auth.
 */
export function requireTotp(): boolean {
  return !(services().rt.isLocal && process.env.FIREBASE_AUTH_EMULATOR_HOST);
}

export type OpenResult = { ok: true; session: Session } | { ok: false; reason: 'segundo_factor' | 'rechazada' };

/** Canjea un ID token de Identity Platform por la cookie de sesión. */
export async function openSession(idToken: string, idpTenantId: string | null): Promise<OpenResult> {
  const { auth, rt } = services();
  const target = idpTenantId ? auth.tenantManager().authForTenant(idpTenantId) : auth;
  const decoded = await target.verifyIdToken(idToken, true).catch(() => null);
  if (!decoded || Date.now() / 1000 - decoded.auth_time > RECENT_LOGIN_SECONDS) return { ok: false, reason: 'rechazada' };
  const a = admit(decoded, { requireTotp: requireTotp() });
  if (!a.ok) return { ok: false, reason: a.reason === 'segundo_factor' ? 'segundo_factor' : 'rechazada' };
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
