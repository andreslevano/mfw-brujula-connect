'use client';

// Sin iconos, como la maqueta: el set del design system no cubre todas las secciones.

import clsx from 'clsx';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export interface NavGroup {
  label: string;
  items: { href: string; label: string; badge?: number }[];
}

export function Nav({ groups }: { groups: NavGroup[] }) {
  const path = usePathname();
  // La entrada más concreta que coincide: /plataforma/salud marca Salud, no Clientes (/plataforma).
  const matches = (href: string): boolean => path === href || path.startsWith(`${href}/`);
  const current = groups.flatMap((g) => g.items).filter((i) => matches(i.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label="Principal" className="relative flex gap-1 overflow-x-auto p-1 lg:flex-col lg:overflow-visible">
      {groups.map((g) => (
        <div key={g.label} className="flex gap-1 lg:flex-col">
          <p className="hidden px-3 pb-1 pt-4 text-secondary text-nav-muted lg:block">{g.label}</p>
          {g.items.map((i) => {
            const active = i.href === current;
            return (
              <Link
                key={i.href}
                href={i.href}
                aria-current={active ? 'page' : undefined}
                className={clsx(
                  'flex min-h-10 flex-none items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2 text-body font-medium',
                  active ? 'bg-nav-active text-on-nav-active' : 'text-nav-text hover:bg-nav-hover',
                )}
              >
                <span>{i.label}</span>
                {i.badge ? (
                  <span className="ml-auto rounded-pill bg-alert px-2 text-secondary font-semibold text-on-alert">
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
