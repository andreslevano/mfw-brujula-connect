import type { ReactNode } from 'react';
import type { NavGroup } from '@/components/layout/nav';
import { Shell } from '@/components/layout/shell';
import { counts } from '@/lib/data';
import { can } from '@/lib/permissions';
import { isDemo, services } from '@/lib/server';
import { requireCustomer } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function MfwLayout({ children }: { children: ReactNode }) {
  const session = await requireCustomer();
  const n = await counts(session.customerId);
  const groups: NavGroup[] = [
    {
      label: 'Operación',
      items: [
        { href: '/resumen', label: 'Resumen' },
        { href: '/clientes', label: 'Clientes' },
        ...(isDemo() && can(session.role, 'demo.alta') ? [{ href: '/alta', label: 'Alta simulada' }] : []),
        { href: '/flujos', label: 'Flujos de datos' },
        { href: '/cuarentena', label: 'Cuarentena', badge: n.quarantine + n.parked },
        { href: '/entregas-fallidas', label: 'Entregas fallidas', badge: n.failed },
        { href: '/tareas', label: 'Tareas manuales', badge: n.tasks },
      ],
    },
    { label: 'Integración', items: [{ href: '/sistemas', label: 'Sistemas' }, { href: '/conexiones', label: 'Conexiones' }] },
    { label: 'Datos', items: [{ href: '/modelo', label: 'Modelo canónico' }, { href: '/contratos', label: 'Contratos de datos' }] },
    {
      label: 'Control',
      items: [{ href: '/seguridad', label: 'Seguridad' }, { href: '/auditoria', label: 'Auditoría' }, { href: '/usuarios', label: 'Usuarios' }, { href: '/configuracion', label: 'Configuración' }],
    },
  ];
  return <Shell session={session} groups={groups} local={services().rt.isLocal}>{children}</Shell>;
}
