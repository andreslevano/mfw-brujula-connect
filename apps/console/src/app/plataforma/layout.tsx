import type { ReactNode } from 'react';
import { Shell } from '@/components/layout/shell';
import { services } from '@/lib/server';
import { requirePlatform } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Consola de la plataforma (ADR 0027 y 0031): solo roles de plataforma, con un token del nivel de proyecto. */
export default async function PlatformLayout({ children }: { children: ReactNode }) {
  const session = await requirePlatform();
  return (
    <Shell
      session={session}
      groups={[{
        label: 'Plataforma',
        items: [
          { href: '/plataforma', label: 'Clientes' }, { href: '/plataforma/conexiones', label: 'Conexiones' },
          { href: '/plataforma/salud', label: 'Salud' }, { href: '/plataforma/accesos', label: 'Accesos' },
          { href: '/plataforma/equipo', label: 'Equipo' },
        ],
      }]}
      local={services().rt.isLocal}
    >
      {/* Diseño §7: aviso fijo en toda la plataforma. */}
      <p role="note" className="mb-6 flex items-center gap-2 rounded-md bg-info-subtle px-4 py-2.5 font-semibold text-info-text">
        <span aria-hidden className="size-1.5 rounded-pill bg-current" />
        Vista de plataforma: lo que miras aquí queda registrado.
      </p>
      {children}
    </Shell>
  );
}
