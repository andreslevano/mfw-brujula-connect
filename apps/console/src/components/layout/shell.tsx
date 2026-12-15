import type { ReactNode } from 'react';
import { ROLE_LABEL } from '@/lib/permissions';
import type { Session } from '@/lib/session';
import { Logo } from '../brand/Logo';
import { buttonClass } from '../ui';
import { Nav, type NavGroup } from './nav';
import { ThemeToggle } from './theme-toggle';

export function Shell({ session, groups, local, children }: { session: Session; groups: NavGroup[]; local: boolean; children: ReactNode }) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-toast focus:bg-surface focus:p-3">
        Saltar al contenido
      </a>
      <aside className="sticky top-0 z-nav bg-nav p-2 lg:h-dvh lg:overflow-y-auto lg:px-3 lg:py-5">
        <div className="flex items-center gap-2.5 px-2 pb-1 lg:pb-3">
          <Logo />
          <p className="font-display font-bold leading-tight text-nav-active">
            Brújula Connect
            <span className="block font-sans text-caption font-medium text-nav-muted">MobilityForWork</span>
          </p>
        </div>
        <Nav groups={groups} />
      </aside>
      <div className="min-w-0">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 lg:px-8">
          <p className="min-w-0 break-words text-caption text-text-muted">
            <span className="font-semibold text-text">{ROLE_LABEL[session.role]}</span> · {session.email}
            {local && ' · entorno local con datos de ejemplo'}
          </p>
          <div className="flex gap-2">
            <ThemeToggle />
            <form action="/api/session/logout" method="post">
              <button type="submit" className={buttonClass.secondary}>Salir</button>
            </form>
          </div>
        </header>
        <main id="contenido" className="max-w-[80rem] px-4 pb-16 pt-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
