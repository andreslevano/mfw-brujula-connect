'use client';

import { isSignInWithEmailLink, signInWithEmailLink, type Auth } from 'firebase/auth';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { buttonClass, Field, inputClass } from '@/components/ui';
import { clientAuth, EMAIL_KEY, firebaseConfig, sendLoginLink } from '@/lib/firebase-client';
import type { Lang, LoginFormCopy } from '@/lib/site-copy';

/**
 * Acceso con enlace de un solo uso por email: sin contraseñas.
 * TODO(brujula): confirmar si el equipo MFW debe entrar con su cuenta de Google Workspace en lugar del enlace.
 */
export function EmailLinkForm({ idpTenantId, lang, t }: { idpTenantId: string | null; lang: Lang; t: LoginFormCopy }) {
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
      window.location.assign('/consola');
    } catch {
      setError(t.expired);
      setStage('form');
    }
  }, [idpTenantId, t.expired]);

  useEffect(() => {
    void clientAuth(idpTenantId).then((a) => {
      if (!a) return;
      a.languageCode = lang;
      auth.current = a;
      if (!isSignInWithEmailLink(a, window.location.href)) return;
      const saved = window.localStorage.getItem(EMAIL_KEY);
      if (saved) void finish(saved);
      else setStage('confirm');
    });
  }, [idpTenantId, lang, finish]);

  async function onSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError('');
    const email = String(new FormData(e.currentTarget).get('email')).trim().toLowerCase();
    if (stage === 'confirm') return finish(email);
    if (!auth.current) return;
    setStage('busy');
    const params = new URLSearchParams();
    if (idpTenantId) params.set('cliente', idpTenantId);
    if (lang === 'en') params.set('lang', 'en');
    try {
      await sendLoginLink(auth.current, email, `/login${params.size ? `?${params}` : ''}`);
    } catch {
      // Misma respuesta exista o no la cuenta.
    }
    setStage('sent');
  }

  if (stage === 'sent') return <p role="status">{t.sent}</p>;
  if (!firebaseConfig.apiKey) return <p className="text-text-muted">{t.disabled}</p>;

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="grid gap-4">
      <Field id="email" label={stage === 'confirm' ? t.confirm : t.email}>
        <input id="email" name="email" type="email" autoComplete="email" required className={inputClass} />
      </Field>
      {error && <p role="alert" className="text-danger-text">{error}</p>}
      <button type="submit" className={buttonClass.primary} disabled={stage === 'busy'}>
        {stage === 'busy' ? t.busy : stage === 'confirm' ? t.enter : t.send}
      </button>
    </form>
  );
}
