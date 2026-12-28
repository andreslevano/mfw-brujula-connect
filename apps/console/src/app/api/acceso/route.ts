import { emailDomain, startDomainJoin } from '@brujula/shared';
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
  const { db, accounts, logger } = services();
  if (!allow(`ip:${ip}`, 10) || !allow(`email:${email}`, 3) || !allow(`dominio:${emailDomain(email)}`, 30)) {
    logger.warn({ action: 'acceso_limitado' }, 'demasiadas peticiones de acceso');
    return Response.json({ ok: true });
  }
  try {
    // Sin cuenta, quizá pueda entrar por su dominio (§4.4): la cuenta se crea sin rol y el rol llega al demostrar el email.
    let target = await loginTenantOf(email);
    if (!target) {
      const join = await startDomainJoin(db, accounts, email);
      if (join) {
        target = { idpTenantId: join.idpTenantId, portal: false };
        logger.info({ action: 'entrada_por_dominio_pedida', domain: emailDomain(email) }, 'cuenta creada por dominio, sin rol');
      }
    }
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
