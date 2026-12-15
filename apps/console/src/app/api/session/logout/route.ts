import { cookies } from 'next/headers';
import { SESSION_COOKIE } from '@/lib/session';
import { sameOrigin } from '@/lib/session-cookie';

export const dynamic = 'force-dynamic';

export function POST(req: Request): Response {
  if (!sameOrigin(req)) return Response.json({ error: 'forbidden' }, { status: 403 });
  cookies().delete(SESSION_COOKIE);
  return new Response(null, { status: 303, headers: { location: '/login' } });
}
