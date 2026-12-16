'use client';

import { buttonClass } from '@/components/ui';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto grid min-h-dvh max-w-prose content-center justify-items-start gap-4 px-4">
      <h1 className="text-page-title">No se ha podido cargar la página</h1>
      <p className="text-text-muted">El fallo ha quedado registrado{error.digest ? ` con la referencia ${error.digest}` : ''}. Vuelve a intentarlo.</p>
      <button type="button" className={buttonClass.primary} onClick={reset}>Reintentar</button>
    </main>
  );
}
