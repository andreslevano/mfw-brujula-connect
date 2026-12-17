import type { ReactNode } from 'react';
import { Shell } from '@/components/layout/shell';
import { services } from '@/lib/server';
import { requirePlatform } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Consola de la plataforma (ADR 0027 y 0031): solo roles de plataforma, con un token del nivel de proyecto. */
export default async function PlatformLayout({ children }: { children: ReactNode }) {
  const session = await requirePlatform();
  return (
    <Shell session={session} groups={[{ label: 'Plataforma', items: [{ href: '/plataforma', label: 'Clientes' }] }]} local={services().rt.isLocal}>
      {children}
    </Shell>
  );
}
