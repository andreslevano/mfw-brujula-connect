'use client';

import { initializeApp } from 'firebase/app';
import { getAuth, inMemoryPersistence, isSignInWithEmailLink, sendSignInLinkToEmail, setPersistence, signInWithEmailLink, type Auth } from 'firebase/auth';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { buttonClass, Field, inputClass } from '@/components/ui';

const EMAIL_KEY = 'brujula-login-email';

/**
 * Acceso con enlace de un solo uso por email: sin contraseñas.
 * TODO(brujula): confirmar si el equipo MFW debe entrar con su cuenta de Google Workspace en lugar del enlace.
 */
export function EmailLinkForm({ config, idpTenantId }: { config: { apiKey: string; authDomain: string; projectId: string }; idpTenantId: string | null }) {
  const auth = useRef<Auth | null>(null);
  const [stage, setStage] = useState<'form' | 'sent' | 'confirm' | 'busy'>('form');
  const [error, setError] = useState('');

  const finish = useCallback(async (email: string): Promise<void> => {
    if (!auth.current) return;
    setStage('busy');
    try {
      const cred = await signInWithEmailLink(auth.current, email, window.location.href);
      const res = await fetch('/api/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ idToken: await cred.user.getIdToken(), idpTenantId }),
      });
      if (!res.ok) throw new Error('sesión rechazada');
      window.localStorage.removeItem(EMAIL_KEY);
      window.location.assign('/');
    } catch {
      setError('El enlace ya se ha usado o ha caducado. Pide uno nuevo.');
      setStage('form');
    }
  }, [idpTenantId]);

  useEffect(() => {
    const a = getAuth(initializeApp(config, 'login'));
    a.languageCode = 'es';
    a.tenantId = idpTenantId;
    auth.current = a;
    // La sesión vive en la cookie del servidor: el navegador no guarda tokens.
    void setPersistence(a, inMemoryPersistence).then(() => {
      if (!isSignInWithEmailLink(a, window.location.href)) return;
      const saved = window.localStorage.getItem(EMAIL_KEY);
      if (saved) void finish(saved);
      else setStage('confirm');
    });
  }, [config, idpTenantId, finish]);

  async function onSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError('');
    const email = String(new FormData(e.currentTarget).get('email')).trim().toLowerCase();
    if (stage === 'confirm') return finish(email);
    if (!auth.current) return;
    setStage('busy');
    try {
      const url = `${window.location.origin}/login${idpTenantId ? `?cliente=${idpTenantId}` : ''}`;
      await sendSignInLinkToEmail(auth.current, email, { url, handleCodeInApp: true });
      window.localStorage.setItem(EMAIL_KEY, email);
    } catch {
      // Misma respuesta exista o no la cuenta.
    }
    setStage('sent');
  }

  if (stage === 'sent') return <p role="status">Si tu email tiene acceso, recibirás un enlace de un solo uso para entrar. Ábrelo en este navegador.</p>;
  return (
    <form onSubmit={(e) => void onSubmit(e)} className="grid gap-4">
      <Field id="email" label={stage === 'confirm' ? 'Confirma tu email para terminar' : 'Email'}>
        <input id="email" name="email" type="email" autoComplete="email" required className={inputClass} />
      </Field>
      {error && <p role="alert" className="text-danger-text">{error}</p>}
      <button type="submit" className={buttonClass.primary} disabled={stage === 'busy'}>
        {stage === 'busy' ? 'Un momento…' : stage === 'confirm' ? 'Entrar' : 'Enviar enlace de acceso'}
      </button>
    </form>
  );
}
