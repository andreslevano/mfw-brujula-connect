import type { Metadata } from 'next';
import { Lockup } from '@/components/brand/lockup';
import { AcceptInvitation } from './accept-invitation';

export const metadata: Metadata = { title: 'Invitación', robots: { index: false } };

/** El token va en el fragmento (`/invitacion#…`): no llega al servidor al cargar la página ni queda en los registros. */
export default function Invitacion() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-6 px-4 py-10">
      <div className="self-start">
        <Lockup shield={40} />
      </div>
      <h1 className="font-heading text-page-title">Te han invitado a la consola</h1>
      <AcceptInvitation />
    </main>
  );
}
