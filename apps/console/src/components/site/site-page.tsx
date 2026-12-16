import { CATALOG, isAvailable, type CatalogEntry } from '@brujula/shared/catalog';
import { Icon, type IconName } from '@/components/ui/icon';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { buttonClass } from '@/components/ui';
import { COPY, SITE_PATH, type Lang } from '@/lib/site-copy';
import { SITE_FLAGS } from '@/lib/site-flags';
import { SiteHeader } from './site-header';

// Conectar el origen, mapear y validar, entregar, devolver, trazar, versionar.
const WHAT_ICONS: IconName[] = ['conexion', 'tarea', 'producto', 'conciliacion', 'auditoria', 'reintentar'];

function Block({ id, title, intro, children, muted }: { id: string; title: string; intro?: string; children: ReactNode; muted?: boolean }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`scroll-mt-20 ${muted ? 'bg-surface-muted' : ''}`}>
      <div className="mx-auto max-w-6xl px-4 py-14">
        <h2 id={`${id}-title`} className="font-heading text-page-title">{title}</h2>
        {intro && <p className="mt-2 max-w-2xl text-text-muted">{intro}</p>}
        <div className="mt-8">{children}</div>
      </div>
    </section>
  );
}

/** Un grupo del catálogo. El estado va con icono y palabra, no solo con color. */
function SystemGroup({ lang, title, entries, available }: { lang: Lang; title: string; entries: readonly CatalogEntry[]; available: boolean }) {
  const t = COPY[lang].systems;
  const id = available ? 'systems-available' : 'systems-soon';
  return (
    <div>
      <h3 id={id} className="flex items-center gap-2 text-subsection">
        <Icon name={available ? 'check' : 'aparcado'} className={available ? 'text-success-text' : 'text-text-muted'} />
        {title} <span className="text-secondary font-normal text-text-muted tabular-nums">({entries.length})</span>
      </h3>
      <ul aria-labelledby={id} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {entries.map((e) => (
          <li key={e.type} className={`rounded-lg border border-border p-4 ${available ? 'bg-surface' : 'bg-surface-muted'}`}>
            <p className="font-semibold">{e.name}</p>
            <p className="mt-1 text-secondary text-text-muted">
              {e.roles.map((r) => t.roles[r]).join(' · ')}
              {!available && e.status !== 'LIVE' && <> · {t.status[e.status]}</>}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Web pública, en el idioma que toque. Sin datos de nadie: es igual para todo el mundo. */
export function SitePage({ lang }: { lang: Lang }) {
  const t = COPY[lang];
  const paths = SITE_PATH[lang];
  // Disponible es solo LIVE con plugin: nada PLANNED ni WAITING_API se anuncia como disponible.
  const available = CATALOG.filter(isAvailable);
  const soon = CATALOG.filter((e) => !isAvailable(e));
  return (
    <div lang={lang} className="min-h-dvh bg-bg text-text">
      <SiteHeader lang={lang} />
      <main id="contenido">
        <section className="bg-nav text-nav-text">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 py-16 lg:py-24">
            <p className="text-body font-semibold uppercase tracking-wide text-nav-muted">{t.hero.eyebrow}</p>
            <h1 className="max-w-3xl font-heading text-display text-nav-active">{t.hero.title}</h1>
            <p className="max-w-2xl text-body">{t.hero.lead}</p>
            <div className="flex flex-wrap gap-3">
              <a href={t.hero.demoHref} className={`${buttonClass.primary} !border-nav-active !bg-nav-active !text-on-nav-active hover:opacity-90`}>{t.hero.demo}</a>
              <Link href={paths.login} className={buttonClass.secondary}>{t.hero.login}</Link>
            </div>
            <p className="text-body text-nav-muted">{t.hero.note}</p>
          </div>
        </section>

        <Block id="what" title={t.what.title} intro={t.what.intro}>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {t.what.items.map((o, i) => (
              <li key={o.title} className="rounded-lg border border-border bg-surface p-5">
                <p className="flex items-center gap-2 font-heading text-subsection"><Icon name={WHAT_ICONS[i] ?? 'flecha'} className="text-text-muted" /> {o.title}</p>
                <p className="mt-2 text-text-muted">{o.body}</p>
              </li>
            ))}
          </ul>
        </Block>

        <Block id="how" title={t.how.title} intro={t.how.intro} muted>
          <ol className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
            {t.how.steps.map((s, i) => (
              <li key={s.title} className="rounded-lg border border-border bg-surface p-5">
                <span className="font-heading text-section-title tabular-nums">{i + 1}</span>
                <p className="mt-1 font-semibold">{s.title}</p>
                <p className="mt-1 text-text-muted">{s.body}</p>
              </li>
            ))}
          </ol>
        </Block>

        <Block id="systems" title={t.systems.title} intro={t.systems.intro}>
          <div className="grid gap-10">
            <SystemGroup lang={lang} title={t.systems.available} entries={available} available />
            <SystemGroup lang={lang} title={t.systems.soon} entries={soon} available={false} />
          </div>
          <p className="mt-6 text-secondary text-text-muted">{t.systems.trademark}</p>
        </Block>

        <Block id="security" title={t.security.title} intro={t.security.intro} muted>
          <ul className="grid gap-3 lg:grid-cols-2">
            {t.security.items.map((x) => (
              <li key={x} className="flex gap-3 rounded-lg border border-border bg-surface p-4">
                <Icon name="escudo" className="mt-0.5 text-text-muted" /> <span>{x}</span>
              </li>
            ))}
          </ul>
        </Block>

        <Block id="start" title={t.start.title}>
          <ol className="grid gap-4 md:grid-cols-3">
            {t.start.steps.map((s, i) => (
              <li key={s} className="rounded-lg border border-border bg-surface p-5">
                <span className="font-heading text-section-title tabular-nums">{i + 1}</span>
                <p className="mt-1">{s}</p>
              </li>
            ))}
          </ol>
          {SITE_FLAGS.domainJoin && <p className="mt-6 max-w-2xl">{t.start.domain}</p>}
          <p className="mt-6 max-w-2xl text-text-muted">{t.start.note}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a href={t.hero.demoHref} className={buttonClass.primary}>{t.start.demo}</a>
            <Link href={paths.login} className={buttonClass.secondary}>{t.start.login}</Link>
          </div>
        </Block>
      </main>
      <footer className="border-t border-border bg-surface">
        <p className="mx-auto max-w-6xl px-4 py-6 text-body text-text-muted">{t.footer}</p>
      </footer>
    </div>
  );
}
