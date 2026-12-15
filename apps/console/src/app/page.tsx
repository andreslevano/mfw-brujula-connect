import { redirect } from 'next/navigation';
import { can } from '@/lib/permissions';
import { getSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const s = await getSession();
  redirect(!s ? '/login' : can(s.role, 'consola.ver') ? '/resumen' : '/portal');
}
