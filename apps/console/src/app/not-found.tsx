import Link from 'next/link';
import { buttonClass } from '@/components/ui';

export default function NotFound() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-prose content-center justify-items-start gap-4 px-4">
      <h1 className="text-page-title">No hay nada en esta dirección</h1>
      <p className="text-text-muted">Puede que el cliente o el registro ya no exista.</p>
      <Link href="/" className={buttonClass.primary}>Ir al inicio</Link>
    </main>
  );
}
