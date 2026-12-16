import { z } from 'zod';
import { acceptInvitation } from '../../../lib/accounts';
import { fragmentSchema, Invitations } from '../../../lib/invitations';
import { services } from '../../../lib/server';
import { sameOrigin } from '../../../lib/session-cookie';

export const dynamic = 'force-dynamic';

const schema = z.object({ token: fragmentSchema });

/**
 * Acepta una invitación de un cliente (ADR 0025 y 0028). Sin sesión: lo que protege es el token, de un solo uso y
 * 72 horas, y que para entrar después hace falta el enlace de acceso que llega al email invitado.
 *
 * - Sin cuenta: se crea en el tenant del cliente, con el rol de la invitación.
 * - Miembro activo: no se toca. Una invitación nunca cambia el rol de nadie.
 * - Email con acceso en otro sitio: no se crea nada y la invitación vuelve a quedar pendiente.
 */
export async function POST(req: Request): Promise<Response> {
  if (!sameOrigin(req)) return Response.json({ error: 'forbidden' }, { status: 403 });
  const body = schema.safeParse(await req.json().catch(() => null));
  // Misma respuesta para un token mal formado, inexistente, usado, revocado o caducado.
  if (!body.success) return Response.json({ error: 'invalid' }, { status: 410 });

  const { db, logger } = services();
  const { customerId, token } = body.data.token;
  const invitations = new Invitations(db.fs, customerId);
  const claimed = await invitations.claim(token);
  if (!claimed) return Response.json({ error: 'invalid' }, { status: 410 });

  const { id, invitation } = claimed;
  const log = { invitation: id.slice(0, 12), customer_id: customerId };
  try {
    const r = await acceptInvitation(invitation);
    if (!r.ok) {
      await invitations.release(id);
      logger.warn({ ...log, action: 'invitacion_bloqueada', reason: r.result }, 'invitación sin efecto');
      return Response.json({ error: r.result }, { status: 409 });
    }
    logger.info({ ...log, action: r.result === 'creada' ? 'invitacion_aceptada' : 'invitacion_sin_efecto', role: invitation.role }, 'invitación procesada');
    return Response.json({ ok: true, email: invitation.email, idpTenantId: r.idpTenantId });
  } catch (err) {
    await invitations.release(id).catch(() => undefined);
    logger.error({ err, ...log }, 'no se pudo aceptar la invitación');
    return Response.json({ error: 'unavailable' }, { status: 503 });
  }
}
