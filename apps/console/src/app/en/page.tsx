import { SitePage } from '@/components/site/site-page';
import { siteMetadata } from '@/lib/site-meta';

export const generateMetadata = () => siteMetadata('en');

export default function HomeEn() {
  return <SitePage lang="en" />;
}
