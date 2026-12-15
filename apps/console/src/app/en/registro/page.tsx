import type { Metadata } from 'next';
import { SignupPage } from '@/components/site/signup-page';

export const metadata: Metadata = { title: 'Create account' };

export default function RegistroEn() {
  return <SignupPage lang="en" />;
}
