import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { siteBase } from './site-base';
import { COPY, SITE_PATH, type Lang } from './site-copy';

export { siteBase };

/**
 * Metadatos de la web pública: título, descripción, idiomas y Open Graph en ES y EN. La base de las URL absolutas sale
 * del host de la petición: la web responde en el dominio de Hosting y en el propio, y no debe apuntar a localhost.
 */
export function siteMetadata(lang: Lang): Metadata {
  const t = COPY[lang].meta;
  const other: Lang = lang === 'es' ? 'en' : 'es';
  return {
    metadataBase: siteBase(headers().get('x-forwarded-host') ?? headers().get('host')),
    title: { absolute: t.title },
    description: t.description,
    robots: { index: true, follow: true },
    alternates: { canonical: SITE_PATH[lang].home, languages: { es: SITE_PATH.es.home, en: SITE_PATH.en.home } },
    openGraph: {
      type: 'website',
      siteName: 'Brújula Connect',
      title: t.title,
      description: t.description,
      locale: t.locale,
      alternateLocale: [COPY[other].meta.locale],
      url: SITE_PATH[lang].home,
    },
    twitter: { card: 'summary', title: t.title, description: t.description },
  };
}
