import { createSecretStore, secretNames } from '@brujula/shared';
import type { AlertLabel } from '@brujula/shared/domain';
import { z } from 'zod';
import { services } from '../../../lib/server';
import { sameOrigin } from '../../../lib/session-cookie';
import { inviteCodeMatches, ipKey, SignupLimiter } from '../../../lib/signup';

export const dynamic = 'force-dynamic';

const schema = z.object({ email: z.email().max(254), code: z.string().regex(/^\d{4}$/) });

/**
 * Crea una cuenta sin rol para quien tiene el código de invitación. Fuera de `run()` porque no hay sesión:
 * la protección es el mismo origen, el límite de intentos y que la cuenta no ve nada hasta que la activan.
 * La respuesta es la misma tanto si el email ya tenía cuenta como si no.
 */
export async function POST(req: Request): Promise<Response> {
  if (!sameOrigin(req)) return Response.json({ error: 'forbidden' }, { status: 403 });
  const body = schema.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ error: 'invalid' }, { status: 400 });

  const { auth, db, logger, rt } = services();
  const limiter = new SignupLimiter(db.fs);
  const ip = ipKey(req.headers.get('x-forwarded-for'));
  if (await limiter.blocked(ip)) {
    logger.warn({ alert: 'signup_limited' satisfies AlertLabel, ip_key: ip }, 'registro bloqueado por intentos');
    return Response.json({ error: 'too_many' }, { status: 429 });
  }

  const expected = await createSecretStore(rt).get(secretNames.signupInviteCode);
  if (!expected) return Response.json({ error: 'closed' }, { status: 503 });
  if (!inviteCodeMatches(body.data.code, expected)) {
    await limiter.fail(ip);
    logger.warn({ ip_key: ip }, 'código de invitación incorrecto');
    return Response.json({ error: 'invalid_code' }, { status: 400 });
  }

  const email = body.data.email.trim().toLowerCase();
  const existing = await auth.getUserByEmail(email).catch((e: { code?: string }) => {
    if (e.code === 'auth/user-not-found') return null;
    throw e;
  });
  // Una cuenta que ya existe no se toca: así nadie cambia el rol de otro con el código.
  if (!existing) {
    const user = await auth.createUser({ email });
    await auth.setCustomUserClaims(user.uid, { role: 'pending' });
    logger.info({ action: 'cuenta_solicitada', uid: user.uid }, 'cuenta creada con el código de invitación');
  }
  return Response.json({ ok: true });
}
