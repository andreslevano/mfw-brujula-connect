import { SitePage } from '@/components/site/site-page';
import { siteMetadata } from '@/lib/site-meta';

export const generateMetadata = () => siteMetadata('es');

export default function Home() {
  return <SitePage lang="es" />;
}
