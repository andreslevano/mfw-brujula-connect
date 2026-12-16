import { z } from 'zod';
import { HOME } from '@/lib/session';
import { openSession, sameOrigin } from '@/lib/session-cookie';

export const dynamic = 'force-dynamic';
const schema = z.object({ idToken: z.string().min(20).max(8_000), idpTenantId: z.string().regex(/^[\w-]{1,64}$/).nullable() });

export async function POST(req: Request): Promise<Response> {
  if (!sameOrigin(req)) return Response.json({ error: 'forbidden' }, { status: 403 });
  const body = schema.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ error: 'invalid' }, { status: 400 });
  const r = await openSession(body.data.idToken, body.data.idpTenantId);
  if (r.ok) return Response.json({ ok: true, home: HOME[r.session.level] });
  // Una cuenta de plataforma sin TOTP solo puede registrar su segundo factor (ADR 0027).
  if (r.reason === 'segundo_factor') return Response.json({ error: 'segundo_factor' }, { status: 403 });
  return Response.json({ error: 'unauthorized' }, { status: 401 });
}
