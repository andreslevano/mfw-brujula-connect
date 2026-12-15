'use client';

import clsx from 'clsx';
import {
  Activity, Boxes, ClipboardList, FileCheck2, Gauge, Plug, PlusCircle, ScrollText, Settings, ShieldAlert, ShieldCheck, Users, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const ICONS: Record<string, LucideIcon> = {
  '/resumen': Gauge, '/clientes': Users, '/alta': PlusCircle, '/flujos': Activity, '/cuarentena': ShieldAlert, '/modelo': Boxes,
  '/contratos': FileCheck2, '/seguridad': ShieldCheck, '/tareas': ClipboardList, '/auditoria': ScrollText, '/configuracion': Settings, '/portal': Plug,
};

export interface NavGroup {
  label: string;
  items: { href: string; label: string; badge?: number }[];
}

export function Nav({ groups }: { groups: NavGroup[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Principal" className="relative flex gap-1 overflow-x-auto p-1 lg:flex-col lg:overflow-visible">
      {groups.map((g) => (
        <div key={g.label} className="flex gap-1 lg:flex-col">
          <p className="hidden px-3 pb-1 pt-4 text-caption text-nav-muted lg:block">{g.label}</p>
          {g.items.map((i) => {
            const active = path === i.href || path.startsWith(`${i.href}/`);
            const Icon = ICONS[i.href] ?? Gauge;
            return (
              <Link
                key={i.href}
                href={i.href}
                aria-current={active ? 'page' : undefined}
                className={clsx(
                  'flex min-h-10 flex-none items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2 text-body-sm font-medium',
                  active ? 'bg-nav-active text-on-nav-active' : 'text-nav-text hover:bg-nav-hover',
                )}
              >
                <Icon aria-hidden size={18} />
                <span>{i.label}</span>
                {i.badge ? (
                  <span className="ml-auto rounded-full bg-alert px-2 text-caption font-semibold text-on-alert">
                    {i.badge}<span className="sr-only"> pendientes</span>
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
