import type { Metadata } from 'next';
import { SitePage } from '@/components/site/site-page';
import { COPY } from '@/lib/site-copy';

export const metadata: Metadata = {
  title: { absolute: COPY.es.meta.title },
  description: COPY.es.meta.description,
  robots: { index: true, follow: true },
  alternates: { languages: { es: '/', en: '/en' } },
};

export default function Home() {
  return <SitePage lang="es" />;
}
