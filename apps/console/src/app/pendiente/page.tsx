import { Clock } from 'lucide-react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Logo } from '@/components/brand/Logo';
import { buttonClass } from '@/components/ui';
import { getSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Cuenta pendiente' };
export const dynamic = 'force-dynamic';

/** Cuenta creada con el código de invitación y aún sin rol. En los dos idiomas: no sabemos con cuál llegó. */
export default async function Pendiente() {
  const s = await getSession();
  if (!s) redirect('/login');
  if (s.role !== 'pending') redirect('/consola');
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-6 px-4 py-10">
      <div className="flex items-center gap-3 self-start rounded-lg bg-nav px-4 py-3 text-nav-active">
        <Logo /> <span className="font-display font-bold">Brújula Connect</span>
      </div>
      <p className="flex items-center gap-2 font-semibold text-warning-text"><Clock aria-hidden size={18} /> Pendiente de activación · Pending activation</p>
      <section className="grid gap-2">
        <h1 className="font-display text-h1">Tu cuenta está pendiente</h1>
        <p className="text-text-muted">Has entrado como <strong className="break-all text-text">{s.email}</strong>. MFW tiene que activar tu acceso; cuando lo haga, vuelve a entrar.</p>
      </section>
      <section lang="en" className="grid gap-2">
        <h2 className="font-display text-h2">Your account is pending</h2>
        <p className="text-text-muted">You’re signed in as <strong className="break-all text-text">{s.email}</strong>. MFW has to activate your access; once it does, sign in again.</p>
      </section>
      <form action="/api/session/logout" method="post">
        <button type="submit" className={buttonClass.secondary}>Salir · Sign out</button>
      </form>
    </main>
  );
}
