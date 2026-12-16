'use client';

import {
  getMultiFactorResolver,
  isSignInWithEmailLink,
  multiFactor,
  signInWithEmailLink,
  signOut,
  TotpMultiFactorGenerator,
  type Auth,
  type MultiFactorError,
  type MultiFactorResolver,
  type TotpSecret,
  type User,
} from 'firebase/auth';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { buttonClass, Field, inputClass } from '@/components/ui';
import { clientAuth, EMAIL_KEY, firebaseConfig, sendLoginLink } from '@/lib/firebase-client';
import type { Lang, LoginFormCopy } from '@/lib/site-copy';

type Stage =
  | { at: 'form' | 'sent' | 'confirm' | 'busy' | 'enrolled' }
  | { at: 'totp'; resolver: MultiFactorResolver }
  | { at: 'enroll'; user: User; secret: TotpSecret; uri: string };

const codeSchema = /^\d{6}$/;

/**
 * Acceso con enlace de un solo uso por email: sin contraseñas (ADR 0027 y 0028).
 * - Sin tenant en la URL, el enlace lo pide el servidor (`/api/acceso`), que sabe dónde tiene cuenta cada email.
 * - Con tenant (`?cliente=` del portal), lo pide el navegador a ese tenant, como hasta ahora.
 * - Las cuentas de plataforma añaden un código TOTP; si aún no lo tienen, lo registran aquí y vuelven a entrar.
 */
export function EmailLinkForm({ idpTenantId, sendFromServer, lang, t }: { idpTenantId: string | null; sendFromServer: boolean; lang: Lang; t: LoginFormCopy }) {
  const auth = useRef<Auth | null>(null);
  const [stage, setStage] = useState<Stage>({ at: 'form' });
  const [error, setError] = useState('');

  const openSession = useCallback(async (user: User): Promise<void> => {
    const res = await fetch('/api/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idToken: await user.getIdToken(), idpTenantId }),
    });
    if (res.status === 403 && ((await res.json()) as { error?: string }).error === 'segundo_factor') {
      const secret = await TotpMultiFactorGenerator.generateSecret(await multiFactor(user).getSession());
      setStage({ at: 'enroll', user, secret, uri: secret.generateQrCodeUrl(user.email ?? undefined, 'Brújula Connect') });
      return;
    }
    if (!res.ok) throw new Error('sesión rechazada');
    window.localStorage.removeItem(EMAIL_KEY);
    window.location.assign(((await res.json()) as { home?: string }).home ?? '/consola');
  }, [idpTenantId]);

  const finish = useCallback(async (email: string): Promise<void> => {
    if (!auth.current) return;
    setStage({ at: 'busy' });
    try {
      const cred = await signInWithEmailLink(auth.current, email, window.location.href);
      await openSession(cred.user);
    } catch (err) {
      if ((err as { code?: string }).code === 'auth/multi-factor-auth-required') {
        setStage({ at: 'totp', resolver: getMultiFactorResolver(auth.current, err as MultiFactorError) });
        return;
      }
      setError(t.expired);
      setStage({ at: 'form' });
    }
  }, [openSession, t.expired]);

  useEffect(() => {
    void clientAuth(idpTenantId).then((a) => {
      if (!a) return;
      a.languageCode = lang;
      auth.current = a;
      if (!isSignInWithEmailLink(a, window.location.href)) return;
      const saved = window.localStorage.getItem(EMAIL_KEY);
      if (saved) void finish(saved);
      else setStage({ at: 'confirm' });
    });
  }, [idpTenantId, lang, finish]);

  async function request(email: string): Promise<void> {
    setStage({ at: 'busy' });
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
    setStage({ at: 'sent' });
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError('');
    const data = new FormData(e.currentTarget);
    const code = String(data.get('code') ?? '').trim();
    if (stage.at === 'totp') {
      const hint = stage.resolver.hints.find((h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID);
      if (!hint || !codeSchema.test(code)) return setError(t.totpWrong);
      try {
        const cred = await stage.resolver.resolveSignIn(TotpMultiFactorGenerator.assertionForSignIn(hint.uid, code));
        await openSession(cred.user);
      } catch {
        setError(t.totpWrong);
      }
      return;
    }
    if (stage.at === 'enroll') {
      if (!codeSchema.test(code)) return setError(t.totpWrong);
      try {
        await multiFactor(stage.user).enroll(TotpMultiFactorGenerator.assertionForEnrollment(stage.secret, code), 'Autenticador');
        // El token de esta entrada no lleva el segundo factor: hay que volver a entrar con él.
        if (auth.current) await signOut(auth.current);
        setStage({ at: 'enrolled' });
      } catch {
        setError(t.totpWrong);
      }
      return;
    }
    const email = String(data.get('email')).trim().toLowerCase();
    if (stage.at === 'confirm') return finish(email);
    return request(email);
  }

  if (stage.at === 'sent') return <p role="status">{t.sent}</p>;
  if (stage.at === 'enrolled') return <p role="status">{t.enrollDone}</p>;
  if (!firebaseConfig.apiKey) return <p className="text-text-muted">{t.disabled}</p>;

  const errorLine = error && <p role="alert" className="text-danger-text">{error}</p>;
  const codeInput = (label: string) => (
    <Field id="code" label={label}>
      <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required className={`${inputClass} font-mono tabular-nums`} />
    </Field>
  );

  if (stage.at === 'totp') {
    return (
      <form onSubmit={(e) => void onSubmit(e)} className="grid gap-4">
        <h2 className="text-section-title">{t.totpTitle}</h2>
        <p className="text-text-muted">{t.totpHelp}</p>
        {codeInput(t.totpTitle)}
        {errorLine}
        <button type="submit" className={buttonClass.primary}>{t.enter}</button>
      </form>
    );
  }

  if (stage.at === 'enroll') {
    return (
      <form onSubmit={(e) => void onSubmit(e)} className="grid gap-4">
        <h2 className="text-section-title">{t.enrollTitle}</h2>
        <p>{t.enrollIntro}</p>
        <p className="grid gap-1">
          <span className="text-label text-text-muted">{t.enrollKey}</span>
          <code className="break-all rounded-md bg-surface-muted p-3 font-mono">{stage.secret.secretKey}</code>
        </p>
        <p><a href={stage.uri} className="text-link underline">{t.enrollOpen}</a></p>
        {codeInput(t.enrollCode)}
        {errorLine}
        <button type="submit" className={buttonClass.primary}>{t.enrollConfirm}</button>
      </form>
    );
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="grid gap-4">
      <Field id="email" label={stage.at === 'confirm' ? t.confirm : t.email}>
        <input id="email" name="email" type="email" autoComplete="email" required className={inputClass} />
      </Field>
      {errorLine}
      <button type="submit" className={buttonClass.primary} disabled={stage.at === 'busy'}>
        {stage.at === 'busy' ? t.busy : stage.at === 'confirm' ? t.enter : t.send}
      </button>
    </form>
  );
}
