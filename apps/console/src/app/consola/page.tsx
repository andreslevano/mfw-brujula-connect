import { redirect } from 'next/navigation';
import { getSession, HOME } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Entrada de la consola: cada cual a lo suyo según su rol. */
export default async function Consola() {
  const s = await getSession();
  if (!s) redirect('/login');
  redirect(HOME[s.level]);
}
