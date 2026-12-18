'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, type ReactNode } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import type { ActionResult } from '@/lib/actions';
import { buttonClass, Code } from './index';

type Action = (prev: unknown, form: FormData) => Promise<ActionResult>;

function Submit({ label, variant, disabled = false }: { label: string; variant: keyof typeof buttonClass; disabled?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={buttonClass[variant]} disabled={pending || disabled}>
      {pending ? 'Un momento…' : label}
    </button>
  );
}

function Message({ result }: { result: ActionResult | null }) {
  return (
    <p role="status" className={result ? `text-secondary ${result.ok ? 'text-success-text' : 'text-danger-text'}` : 'sr-only'}>
      {result?.message}
    </p>
  );
}

/** Formulario de una acción de servidor con su resultado al lado. Con `confirm`, pide confirmación en un diálogo. */
export function ActionForm({
  action, label, variant = 'secondary', hidden = {}, confirm, disabled = false, children,
}: {
  action: Action;
  label: string;
  variant?: keyof typeof buttonClass;
  hidden?: Record<string, string>;
  confirm?: { title: string; body: string };
  /** Visible pero sin efecto: así su último mensaje sigue a la vista cuando la acción deja de aplicar. */
  disabled?: boolean;
  children?: ReactNode;
}) {
  const [result, submit] = useFormState<ActionResult | null, FormData>(action, null);
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!result) return;
    dialog.current?.close();
    if (result.ok) form.current?.reset();
    if (!result.ok || !result.href) return;
    // En la misma página se refrescan los datos sin recargar, para que el mensaje siga a la vista.
    if (result.href === pathname) router.refresh();
    else window.location.assign(result.href);
  }, [result, pathname, router]);

  const inputs = Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  return (
    <div className="grid min-w-0 gap-1.5">
      {confirm ? (
        <>
          <button type="button" className={buttonClass[variant]} disabled={disabled} onClick={() => dialog.current?.showModal()}>{label}</button>
          <dialog ref={dialog} aria-label={confirm.title} className="m-auto w-[min(34rem,calc(100%-2rem))] rounded-lg border border-border bg-surface p-6 text-text backdrop:bg-scrim">
            <form ref={form} action={submit} className="grid gap-4">
              <h2 className="text-section-title">{confirm.title}</h2>
              <p>{confirm.body}</p>
              {inputs}
              {children}
              <div className="flex flex-wrap gap-2">
                <Submit label={label} variant={variant} />
                <button type="button" className={buttonClass.secondary} onClick={() => dialog.current?.close()}>Cancelar</button>
              </div>
            </form>
          </dialog>
        </>
      ) : (
        <form ref={form} action={submit} className={children ? 'grid gap-4' : undefined}>
          {inputs}
          {children}
          <div><Submit label={label} variant={variant} disabled={disabled} /></div>
        </form>
      )}
      <Message result={result} />
      {result?.secret && (
        <div className="grid gap-2 rounded-md bg-accent p-4 text-on-accent">
          <p className="font-semibold">Copia estos datos en el módulo Brújula Connector de tu Odoo. El secreto no se vuelve a mostrar.</p>
          <p className="break-all">URL: <Code>{result.secret.webhook_url}</Code></p>
          <p className="break-all">Secreto: <Code>{result.secret.webhook_secret}</Code></p>
          <div><button type="button" className={buttonClass.secondary} onClick={() => window.location.reload()}>Ya lo he copiado</button></div>
        </div>
      )}
      {result?.invitation && (
        <div className="grid gap-2 rounded-md bg-accent p-4 text-on-accent">
          <p className="font-semibold">Envía este enlace a {result.invitation.email}. No se vuelve a mostrar.</p>
          <p className="break-all"><Code>{result.invitation.url}</Code></p>
          <p className="text-secondary">Sirve una vez, durante 72 horas. Para entrar hará falta además el enlace de acceso que llegará a ese email.</p>
          <div><button type="button" className={buttonClass.secondary} onClick={() => window.location.reload()}>Ya lo he enviado</button></div>
        </div>
      )}
    </div>
  );
}
