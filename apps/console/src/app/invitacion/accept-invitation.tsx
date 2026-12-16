'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { buttonClass } from '@/components/ui';
import { Icon } from '@/components/ui/icon';
import { clientAuth, firebaseConfig, sendLoginLink } from '@/lib/firebase-client';

type Stage = { at: 'loading' | 'missing' | 'ready' | 'busy' | 'invalid' | 'blocked' | 'error' } | { at: 'sent' | 'local'; email: string };

/**
 * Se acepta con un botón, no al cargar: los programas que abren enlaces para previsualizarlos no gastan la invitación.
 * Aceptada, se envía el enlace de acceso al email invitado; solo quien lo reciba puede entrar.
 */
export function AcceptInvitation() {
  const [token, setToken] = useState('');
  const [stage, setStage] = useState<Stage>({ at: 'loading' });

  useEffect(() => {
    const t = window.location.hash.slice(1);
    if (t) {
      // Fuera de la barra de direcciones y del historial en cuanto se lee.
      window.history.replaceState(null, '', window.location.pathname);
      setToken(t);
      setStage({ at: 'ready' });
    } else {
      // Si el efecto se repite (modo estricto de React), el token ya se leyó: no se pierde.
      setStage((s) => (s.at === 'loading' ? { at: 'missing' } : s));
    }
  }, []);

  async function accept(): Promise<void> {
    setStage({ at: 'busy' });
    try {
      const res = await fetch('/api/invitacion', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
      if (res.status === 410) return setStage({ at: 'invalid' });
      if (res.status === 409) return setStage({ at: 'blocked' });
      if (!res.ok) return setStage({ at: 'error' });
      const { email, idpTenantId } = (await res.json()) as { email: string; idpTenantId: string };
      const auth = await clientAuth(idpTenantId);
      if (!auth || !firebaseConfig.apiKey) return setStage({ at: 'local', email });
      await sendLoginLink(auth, email, `/login?t=${encodeURIComponent(idpTenantId)}`);
      setStage({ at: 'sent', email });
    } catch {
      setStage({ at: 'error' });
    }
  }

  switch (stage.at) {
    case 'loading':
      return <p role="status" className="text-text-muted">Comprobando la invitación…</p>;
    case 'missing':
    case 'invalid':
      return (
        <div className="grid gap-4">
          <p role="alert" className="flex items-center gap-2 font-semibold text-danger-text"><Icon name="alerta" /> Invitación no válida</p>
          <p>Este enlace no sirve: puede que ya se haya usado, que haya caducado (duran 72 horas) o que lo hayan revocado. Pide otro a quien te invitó.</p>
        </div>
      );
    case 'blocked':
      return (
        <div className="grid gap-4">
          <p role="alert" className="flex items-center gap-2 font-semibold text-danger-text"><Icon name="alerta" /> No se ha podido crear la cuenta</p>
          <p>Ese email ya tiene acceso a Brújula por otra vía, y cada persona solo puede tener una cuenta. Habla con quien te invitó.</p>
        </div>
      );
    case 'sent':
      return (
        <div role="status" className="grid gap-2">
          <p className="flex items-center gap-2 font-semibold text-success-text"><Icon name="check" /> Cuenta lista</p>
          <p>Te hemos enviado un enlace de acceso a <strong className="break-all">{stage.email}</strong>. Ábrelo en este navegador para entrar.</p>
        </div>
      );
    case 'local':
      return (
        <div role="status" className="grid gap-4">
          <p className="flex items-center gap-2 font-semibold text-success-text"><Icon name="check" /> Cuenta lista</p>
          <p>Cuenta creada para <strong className="break-all">{stage.email}</strong>. En local no se envían emails: entra desde la página de acceso.</p>
          <div><Link href="/login" className={buttonClass.primary}>Ir a entrar</Link></div>
        </div>
      );
    default:
      return (
        <div className="grid gap-4">
          <p>Al aceptar se crea tu cuenta y te enviamos un enlace de acceso al email al que va dirigida la invitación. Sin contraseñas.</p>
          {stage.at === 'error' && <p role="alert" className="text-danger-text">No se ha podido completar. Inténtalo de nuevo en unos minutos.</p>}
          <div>
            <button type="button" className={buttonClass.primary} disabled={stage.at === 'busy'} onClick={() => void accept()}>
              {stage.at === 'busy' ? 'Un momento…' : 'Aceptar la invitación'}
            </button>
          </div>
        </div>
      );
  }
}
