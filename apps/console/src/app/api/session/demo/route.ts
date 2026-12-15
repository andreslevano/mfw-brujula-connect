import { z } from 'zod';
import { isDemo, services } from '@/lib/server';
import { openSession, sameOrigin } from '@/lib/session-cookie';

export const dynamic = 'force-dynamic';

/** Solo local (`BRUJULA_DEMO=1` y emuladores): entra como un usuario del seed, sin contraseña. */
export async function POST(req: Request): Promise<Response> {
  if (!isDemo()) return new Response(null, { status: 404 });
  if (!sameOrigin(req)) return Response.json({ error: 'forbidden' }, { status: 403 });
  const form = await req.formData();
  const uid = z.string().min(1).max(128).parse(form.get('uid'));
  const idp = z.string().max(64).parse(form.get('idp') ?? '') || null;
  const { auth } = services();
  const customToken = await (idp ? auth.tenantManager().authForTenant(idp) : auth).createCustomToken(uid);
  const res = await fetch(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: customToken, returnSecureToken: true, ...(idp ? { tenantId: idp } : {}) }) },
  );
  const { idToken } = z.object({ idToken: z.string() }).parse(await res.json());
  const session = await openSession(idToken, idp);
  return new Response(null, { status: 303, headers: { location: session ? '/consola' : '/login?error=1' } });
}
