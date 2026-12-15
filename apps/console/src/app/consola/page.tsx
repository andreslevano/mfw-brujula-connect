import { redirect } from 'next/navigation';
import { can } from '@/lib/permissions';
import { getSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Entrada de la consola: cada cual a lo suyo según su rol. */
export default async function Consola() {
  const s = await getSession();
  if (!s) redirect('/login');
  if (s.role === 'pending') redirect('/pendiente');
  redirect(can(s.role, 'consola.ver') ? '/resumen' : '/portal');
}
