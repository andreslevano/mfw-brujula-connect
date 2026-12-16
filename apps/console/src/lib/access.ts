import { createHash } from 'node:crypto';
import { identityOf } from '@brujula/shared';
import { services } from './server';

/** Dónde entra un email: `undefined` si no tiene cuenta; `null` es el nivel de proyecto (plataforma). */
export async function loginTenantOf(email: string): Promise<{ idpTenantId: string | null; portal: boolean } | undefined> {
  const { db } = services();
  const identity = await identityOf(db, email);
  if (!identity) return undefined;
  if (identity.level === 'plataforma') return { idpTenantId: null, portal: false };
  if (identity.level === 'cliente' && identity.customer_id) {
    const c = (await db.customer(identity.customer_id).get()).data();
    return c?.idp_tenant_id && c.status === 'activo' ? { idpTenantId: c.idp_tenant_id, portal: false } : undefined;
  }
  if (identity.tenant_id) {
    const t = (await db.tenant(identity.tenant_id).get()).data();
    return t?.idp_tenant_id ? { idpTenantId: t.idp_tenant_id, portal: true } : undefined;
  }
  return undefined;
}

/**
 * Envía el enlace de acceso desde el servidor, con la API pública de Identity Platform y la clave del navegador
 * (`Referer` incluido, por si la clave está restringida por origen). El enlace vuelve a `/login` con el tenant en la
 * URL: solo lo ve quien abre el email.
 */
export async function sendLoginLink(input: { email: string; idpTenantId: string | null; portal: boolean; origin: string; lang: 'es' | 'en' }): Promise<boolean> {
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const key = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || (emulator ? 'demo' : '');
  if (!key) return false;
  const params = new URLSearchParams();
  if (input.idpTenantId) params.set(input.portal ? 'cliente' : 't', input.idpTenantId);
  if (input.lang === 'en') params.set('lang', 'en');
  const base = emulator ? `http://${emulator}/identitytoolkit.googleapis.com` : 'https://identitytoolkit.googleapis.com';
  const res = await fetch(`${base}/v1/accounts:sendOobCode?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', referer: `${input.origin}/`, 'x-firebase-locale': input.lang },
    body: JSON.stringify({
      requestType: 'EMAIL_SIGNIN',
      email: input.email,
      continueUrl: `${input.origin}/login${params.size ? `?${params}` : ''}`,
      canHandleCodeInApp: true,
      ...(input.idpTenantId ? { tenantId: input.idpTenantId } : {}),
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  return res.ok;
}

/**
 * Límite por instancia, de mejor esfuerzo: unas pocas peticiones por IP y por email cada diez minutos. Cada email
 * que se envía cuesta y llega a un buzón real: no se puede usar para inundar a nadie.
 */
const WINDOW_MS = 10 * 60_000;
const hits = new Map<string, { n: number; until: number }>();
export function allow(key: string, max: number, now = Date.now()): boolean {
  if (hits.size > 50_000) hits.clear();
  const h = createHash('sha256').update(key).digest('hex').slice(0, 32);
  const cur = hits.get(h);
  if (!cur || cur.until <= now) {
    hits.set(h, { n: 1, until: now + WINDOW_MS });
    return true;
  }
  cur.n++;
  return cur.n <= max;
}
