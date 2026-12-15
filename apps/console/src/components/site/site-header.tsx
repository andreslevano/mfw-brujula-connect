import Link from 'next/link';
import { Logo } from '@/components/brand/Logo';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { buttonClass } from '@/components/ui';
import { COPY, SITE_PATH, type Lang } from '@/lib/site-copy';

/** Cabecera de la web pública: secciones, idioma, tema y acceso. */
export function SiteHeader({ lang, sections = true }: { lang: Lang; sections?: boolean }) {
  const t = COPY[lang].nav;
  const other: Lang = lang === 'es' ? 'en' : 'es';
  return (
    <header className="sticky top-0 z-header border-b border-border bg-surface">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-toast focus:bg-surface focus:p-3">
        {t.skip}
      </a>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
        <Link href={SITE_PATH[lang].home} className="flex items-center gap-2 rounded-md bg-nav px-3 py-2 text-nav-active">
          <Logo size={24} /> <span className="font-display font-bold">Brújula Connect</span>
        </Link>
        {sections && (
          <nav aria-label={t.menu} className="max-lg:hidden">
            <ul className="flex gap-5 text-body-sm">
              {(['what', 'offer', 'scope', 'security'] as const).map((k) => (
                <li key={k}><a href={`#${k}`} className="text-text-muted hover:text-text">{t[k]}</a></li>
              ))}
            </ul>
          </nav>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Link href={SITE_PATH[other].home} hrefLang={other} lang={other} className={buttonClass.secondary}>{t.other}</Link>
          <ThemeToggle label={t.theme} />
          <Link href={SITE_PATH[lang].login} className={buttonClass.secondary}>{t.login}</Link>
          <Link href={SITE_PATH[lang].signup} className={`${buttonClass.primary} max-sm:hidden`}>{t.signup}</Link>
        </div>
      </div>
    </header>
  );
}
