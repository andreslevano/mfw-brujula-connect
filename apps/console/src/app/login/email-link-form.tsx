'use client';

import { isSignInWithEmailLink, signInWithEmailLink, type Auth } from 'firebase/auth';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { buttonClass, Field, inputClass } from '@/components/ui';
import { clientAuth, EMAIL_KEY, firebaseConfig, sendLoginLink } from '@/lib/firebase-client';
import type { Lang, LoginFormCopy } from '@/lib/site-copy';

/**
 * Acceso con enlace de un solo uso por email: sin contraseñas ni segundo factor en Brújula (ADR 0027 y 0028).
 * - Sin tenant en la URL, el enlace lo pide el servidor (`/api/acceso`), que sabe dónde tiene cuenta cada email.
 * - Con tenant (`?cliente=` del portal), lo pide el navegador a ese tenant, como hasta ahora.
 */
export function EmailLinkForm({ idpTenantId, sendFromServer, lang, t }: { idpTenantId: string | null; sendFromServer: boolean; lang: Lang; t: LoginFormCopy }) {
  const auth = useRef<Auth | null>(null);
  const [stage, setStage] = useState<'form' | 'sent' | 'confirm' | 'busy'>('form');
  const [error, setError] = useState('');

  const finish = useCallback(async (email: string): Promise<void> => {
    if (!auth.current) return;
    setStage('busy');
    try {
      const cred = await signInWithEmailLink(auth.current, email, window.location.href);
      const open = async (fresh: boolean): Promise<Response> => fetch('/api/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ idToken: await cred.user.getIdToken(fresh), idpTenantId }),
      });
      let res = await open(false);
      // Entrada por dominio: el rol se acaba de asignar y llega con un token nuevo. Solo un reintento.
      if (res.status === 409) res = await open(true);
      if (!res.ok) throw new Error('sesión rechazada');
      window.localStorage.removeItem(EMAIL_KEY);
      window.location.assign(((await res.json()) as { home?: string }).home ?? '/consola');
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

  async function request(email: string): Promise<void> {
    setStage('busy');
    try {
      if (sendFromServer) {
        window.localStorage.setItem(EMAIL_KEY, email);
        await fetch('/api/acceso', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, lang }) });
      } else if (auth.current) {
        const params = new URLSearchParams();
        if (idpTenantId) params.set('cliente', idpTenantId);
        if (lang === 'en') params.set('lang', 'en');
        await sendLoginLink(auth.current, email, `/login${params.size ? `?${params}` : ''}`);
      }
    } catch {
      // Misma respuesta exista o no la cuenta.
    }
    setStage('sent');
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError('');
    const email = String(new FormData(e.currentTarget).get('email')).trim().toLowerCase();
    if (stage === 'confirm') return finish(email);
    return request(email);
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
