import type { Metadata } from 'next';
import { SignupPage } from '@/components/site/signup-page';

export const metadata: Metadata = { title: 'Crear cuenta' };

export default function Registro() {
  return <SignupPage lang="es" />;
}
