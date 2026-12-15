'use client';

import { useState, type FormEvent } from 'react';
import { buttonClass, Field, inputClass } from '@/components/ui';
import { clientAuth, sendLoginLink } from '@/lib/firebase-client';
import { COPY, type Lang } from '@/lib/site-copy';

type ErrorKey = keyof (typeof COPY)['es']['signup']['errors'];

/** Pide la cuenta al servidor y, si se crea, envía el enlace para entrar. Ni el código ni el email se guardan aquí. */
export function SignupForm({ lang }: { lang: Lang }) {
  const t = COPY[lang].signup;
  const [stage, setStage] = useState<'form' | 'busy' | 'sent' | 'local'>('form');
  const [error, setError] = useState<ErrorKey | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError(null);
    const data = new FormData(e.currentTarget);
    const email = String(data.get('email')).trim().toLowerCase();
    const code = String(data.get('code')).trim();
    setStage('busy');
    try {
      const res = await fetch('/api/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, code }) });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        const key = body.error && body.error in t.errors ? (body.error as ErrorKey) : 'other';
        setError(key);
        setStage('form');
        return;
      }
      const auth = await clientAuth(null);
      if (!auth) {
        setStage('local');
        return;
      }
      auth.languageCode = lang;
      await sendLoginLink(auth, email, lang === 'en' ? '/login?lang=en' : '/login');
      setStage('sent');
    } catch {
      setError('other');
      setStage('form');
    }
  }

  if (stage === 'sent' || stage === 'local') return <p role="status" className="rounded-lg bg-success-subtle p-4 text-success-text">{stage === 'sent' ? t.sent : t.local}</p>;

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="grid gap-4">
      <Field id="email" label={t.email}>
        <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} className={inputClass} />
      </Field>
      <Field id="code" label={t.code} hint={t.codeHint}>
        <input
          id="code" name="code" type="password" inputMode="numeric" pattern="\d{4}" minLength={4} maxLength={4} required
          autoComplete="off" aria-describedby="code-hint" className={`${inputClass} max-w-40 tabular-nums tracking-widest`}
        />
      </Field>
      {error && <p role="alert" className="text-danger-text">{t.errors[error]}</p>}
      <button type="submit" className={buttonClass.primary} disabled={stage === 'busy'}>{stage === 'busy' ? t.busy : t.submit}</button>
    </form>
  );
}
