import { levelOf, roleSchema, type Level, type Role } from '@brujula/shared/domain';

/** Lo que importa de un token de Identity Platform, ya verificado. */
export interface TokenClaims {
  role?: unknown;
  firebase: { tenant?: unknown };
}

export type Admission = { ok: true; role: Role; level: Level } | { ok: false; reason: 'sin_rol' | 'nivel' };

/**
 * Primera criba de un token (ADR 0027), sin leer nada: el rol y el nivel del token.
 * Un rol de plataforma solo vale con un token del nivel de proyecto, y uno de cliente o de portal solo con uno de
 * tenant: un rol de plataforma en un token de cliente se rechaza, y al revés también.
 *
 * Sin segundo factor en Brújula (decisión del 17 dic 2026, ADR 0027): la plataforma entra con el enlace de email, y la
 * protección del buzón (verificación en dos pasos de Google Workspace) queda del lado del proveedor del correo.
 *
 * Lo que depende de Firestore (que el cliente exista, no esté suspendido y sea dueño de ese tenant) va después.
 */
export function admit(token: TokenClaims): Admission {
  const role = roleSchema.safeParse(token.role);
  if (!role.success) return { ok: false, reason: 'sin_rol' };
  const level = levelOf(role.data);
  const inTenant = typeof token.firebase.tenant === 'string' && token.firebase.tenant !== '';
  if ((level === 'plataforma') === inTenant) return { ok: false, reason: 'nivel' };
  return { ok: true, role: role.data, level };
}

/** Horas de sesión por nivel (C17): una hora en plataforma, cuatro en cliente. El portal sigue como estaba. */
export const SESSION_HOURS: Record<Level, number> = { plataforma: 1, cliente: 4, portal: 8 };
