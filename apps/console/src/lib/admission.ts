import { levelOf, roleSchema, type Level, type Role } from '@brujula/shared/domain';

/** Lo que importa de un token de Identity Platform, ya verificado. */
export interface TokenClaims {
  role?: unknown;
  firebase: { tenant?: unknown; sign_in_second_factor?: unknown };
}

export type Admission = { ok: true; role: Role; level: Level } | { ok: false; reason: 'sin_rol' | 'nivel' | 'segundo_factor' };

/**
 * Primera criba de un token (ADR 0027), sin leer nada: el rol, el nivel del token y el segundo factor.
 * - Un rol de plataforma solo vale con un token del nivel de proyecto, y uno de cliente o de portal solo con uno de
 *   tenant: un rol de plataforma en un token de cliente se rechaza, y al revés también.
 * - Los roles de plataforma exigen haber entrado con TOTP. Solo se comprueba al abrir la sesión: la cookie solo la
 *   emite `openSession`. En local no se exige, porque el emulador no admite TOTP (prueba C12).
 *
 * Lo que depende de Firestore (que el cliente exista, no esté suspendido y sea dueño de ese tenant) va después.
 */
export function admit(token: TokenClaims, opts: { requireTotp: boolean }): Admission {
  const role = roleSchema.safeParse(token.role);
  if (!role.success) return { ok: false, reason: 'sin_rol' };
  const level = levelOf(role.data);
  const inTenant = typeof token.firebase.tenant === 'string' && token.firebase.tenant !== '';
  if ((level === 'plataforma') === inTenant) return { ok: false, reason: 'nivel' };
  if (level === 'plataforma' && opts.requireTotp && token.firebase.sign_in_second_factor !== 'totp') {
    return { ok: false, reason: 'segundo_factor' };
  }
  return { ok: true, role: role.data, level };
}

/** Horas de sesión por nivel (C17): una hora en plataforma, cuatro en cliente. El portal sigue como estaba. */
export const SESSION_HOURS: Record<Level, number> = { plataforma: 1, cliente: 4, portal: 8 };
