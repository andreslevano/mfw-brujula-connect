import Link from 'next/link';
import { COPY, SITE_PATH, type Lang } from '@/lib/site-copy';
import { SignupForm } from './signup-form';
import { SiteHeader } from './site-header';

export function SignupPage({ lang }: { lang: Lang }) {
  const t = COPY[lang].signup;
  return (
    <div lang={lang} className="min-h-dvh bg-bg text-text">
      <SiteHeader lang={lang} sections={false} />
      <main id="contenido" className="mx-auto grid max-w-md gap-6 px-4 py-12">
        <h1 className="font-heading text-page-title">{t.title}</h1>
        <p className="text-text-muted">{t.intro}</p>
        <SignupForm lang={lang} />
        <p className="text-text-muted">
          {t.haveAccount} <Link href={SITE_PATH[lang].login} className="font-semibold text-text underline">{t.login}</Link>
        </p>
        <Link href={SITE_PATH[lang].home} className="text-body text-text-muted underline">{t.back}</Link>
      </main>
    </div>
  );
}
