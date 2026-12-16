import { roleSchema } from '@brujula/shared/domain';
import { z } from 'zod';
import { Invitations, tokenSchema } from '../../../lib/invitations';
import { services } from '../../../lib/server';
import { sameOrigin } from '../../../lib/session-cookie';

export const dynamic = 'force-dynamic';

const schema = z.object({ token: tokenSchema });

/**
 * Acepta una invitación del equipo de MFW (ADR 0025). Sin sesión: lo que protege es el token, de un solo uso
 * y 72 horas, y que para entrar después hace falta el enlace de acceso que llega al email invitado.
 *
 * - Sin cuenta: se crea con el rol de la invitación.
 * - Con una cuenta antigua sin rol válido (las `pending` del registro con código): se le da el rol.
 * - Con una cuenta que ya tiene rol: no se toca. Una invitación nunca cambia el rol de nadie.
 */
export async function POST(req: Request): Promise<Response> {
  if (!sameOrigin(req)) return Response.json({ error: 'forbidden' }, { status: 403 });
  const body = schema.safeParse(await req.json().catch(() => null));
  // Misma respuesta para un token mal formado, inexistente, usado, revocado o caducado.
  if (!body.success) return Response.json({ error: 'invalid' }, { status: 410 });

  const { auth, db, logger } = services();
  const invitations = new Invitations(db.fs);
  const claimed = await invitations.claim(body.data.token);
  if (!claimed) return Response.json({ error: 'invalid' }, { status: 410 });

  const { id, invitation } = claimed;
  try {
    const existing = await auth.getUserByEmail(invitation.email).catch((e: { code?: string }) => {
      if (e.code === 'auth/user-not-found') return null;
      throw e;
    });
    const current = roleSchema.safeParse(existing?.customClaims?.role);
    if (existing && current.success) {
      logger.info({ action: 'invitacion_sin_efecto', uid: existing.uid, invitation: id.slice(0, 12) }, 'la cuenta ya tenía rol');
    } else {
      const user = existing ?? (await auth.createUser({ email: invitation.email }));
      await auth.setCustomUserClaims(user.uid, { role: invitation.role });
      await auth.revokeRefreshTokens(user.uid);
      logger.info({ action: 'invitacion_aceptada', uid: user.uid, role: invitation.role, invitation: id.slice(0, 12) }, 'cuenta creada por invitación');
    }
  } catch (err) {
    await invitations.release(id).catch(() => undefined);
    logger.error({ err, invitation: id.slice(0, 12) }, 'no se pudo aceptar la invitación');
    return Response.json({ error: 'unavailable' }, { status: 503 });
  }
  return Response.json({ ok: true, email: invitation.email });
}
