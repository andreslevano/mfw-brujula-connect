import { z } from 'zod';
import { allow, loginTenantOf, sendLoginLink } from '../../../lib/access';
import { services } from '../../../lib/server';
import { sameOrigin } from '../../../lib/session-cookie';
import { siteBase } from '../../../lib/site-base';

export const dynamic = 'force-dynamic';

const schema = z.object({ email: z.email().max(254), lang: z.enum(['es', 'en']).default('es') });

/**
 * Pide el enlace de acceso (§4.2). La respuesta es siempre la misma, tenga o no cuenta el email y sea de donde sea:
 * no revela quién tiene acceso ni a qué cliente pertenece.
 */
export async function POST(req: Request): Promise<Response> {
  if (!sameOrigin(req)) return Response.json({ error: 'forbidden' }, { status: 403 });
  const body = schema.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ error: 'invalid' }, { status: 400 });
  const email = body.data.email.trim().toLowerCase();
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'desconocida';
  const { logger } = services();
  if (!allow(`ip:${ip}`, 10) || !allow(`email:${email}`, 3)) {
    logger.warn({ action: 'acceso_limitado' }, 'demasiadas peticiones de acceso');
    return Response.json({ ok: true });
  }
  try {
    const target = await loginTenantOf(email);
    if (target) {
      const origin = siteBase(req.headers.get('x-forwarded-host') ?? req.headers.get('host')).origin;
      const sent = await sendLoginLink({ email, ...target, origin, lang: body.data.lang });
      if (!sent) logger.warn({ action: 'acceso_no_enviado' }, 'Identity Platform no envió el enlace');
    }
  } catch (err) {
    logger.error({ err }, 'no se pudo procesar la petición de acceso');
  }
  return Response.json({ ok: true });
}
