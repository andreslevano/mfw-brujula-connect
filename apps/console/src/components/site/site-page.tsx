import { Icon, type IconName } from '@/components/ui/icon';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { buttonClass } from '@/components/ui';
import { COPY, SITE_PATH, type Lang } from '@/lib/site-copy';
import { SiteHeader } from './site-header';

// Alta, dato maestro, retorno, baja, carga inicial. Falta en el set un icono de carga: se usa `flecha` (pedido a diseño).
const FLOW_ICONS: IconName[] = ['alta', 'producto', 'conciliacion', 'baja', 'flecha'];
// Calidad, contratos, portal, trazabilidad, mapping con IA, operación.
const OFFER_ICONS: IconName[] = ['tarea', 'auditoria', 'llave', 'conexion', 'ia', 'reintentar'];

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

/** Web comercial, en el idioma que toque. Sin datos: es igual para todo el mundo. */
export function SitePage({ lang }: { lang: Lang }) {
  const t = COPY[lang];
  const paths = SITE_PATH[lang];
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
              <Link href={paths.signup} className={`${buttonClass.primary} !border-nav-active !bg-nav-active !text-on-nav-active hover:opacity-90`}>{t.hero.primary}</Link>
              <Link href={paths.login} className={buttonClass.secondary}>{t.hero.secondary}</Link>
            </div>
            <p className="text-body text-nav-muted">{t.hero.note}</p>
          </div>
        </section>

        <Block id="what" title={t.what.title} intro={t.what.intro}>
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {t.what.flows.map((f, i) => {
              return (
                <li key={f.title} className="rounded-lg border border-border bg-surface p-5">
                  <p className="flex items-center gap-2 font-heading text-subsection">
                    <Icon name={FLOW_ICONS[i] ?? 'flecha'} className="text-text-muted" />
                    <span className="text-secondary font-semibold text-text-muted">{String.fromCharCode(65 + i)}</span> {f.title}
                  </p>
                  <p className="mt-2 text-text-muted">{f.body}</p>
                </li>
              );
            })}
          </ol>
        </Block>

        <Block id="offer" title={t.offer.title} muted>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {t.offer.items.map((o, i) => {
              return (
                <li key={o.title} className="rounded-lg border border-border bg-surface p-5">
                  <p className="flex items-center gap-2 font-heading text-subsection"><Icon name={OFFER_ICONS[i] ?? 'flecha'} className="text-text-muted" /> {o.title}</p>
                  <p className="mt-2 text-text-muted">{o.body}</p>
                </li>
              );
            })}
          </ul>
        </Block>

        <Block id="scope" title={t.scope.title}>
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-lg border border-border bg-surface p-5">
              <h3 className="text-subsection">{t.scope.inTitle}</h3>
              <ul className="mt-3 grid gap-2">
                {t.scope.in.map((x) => <li key={x} className="flex gap-2"><Icon name="check" className="mt-0.5 text-success-text" /> <span>{x}</span></li>)}
              </ul>
            </div>
            <div className="rounded-lg border border-border bg-surface-muted p-5">
              <h3 className="text-subsection">{t.scope.outTitle}</h3>
              <ul className="mt-3 grid gap-2 text-text-muted">
                {t.scope.out.map((x) => <li key={x} className="flex gap-2"><span aria-hidden>—</span> {x}</li>)}
              </ul>
            </div>
          </div>
        </Block>

        <Block id="security" title={t.security.title} muted>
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
          <Link href={paths.signup} className={`${buttonClass.primary} mt-6`}>{t.start.cta}</Link>
        </Block>
      </main>
      <footer className="border-t border-border bg-surface">
        <p className="mx-auto max-w-6xl px-4 py-6 text-body text-text-muted">{t.footer}</p>
      </footer>
    </div>
  );
}
