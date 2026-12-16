import clsx from 'clsx';
import type { ReactNode } from 'react';

export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const TONE: Record<Tone, string> = {
  success: 'bg-success-subtle text-success-text',
  warning: 'bg-warning-subtle text-warning-text',
  danger: 'bg-danger-subtle text-danger-text',
  info: 'bg-info-subtle text-info-text',
  neutral: 'bg-surface-muted text-text-muted',
};

/** Estado: siempre texto, el color solo acompaña. */
export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={clsx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-pill px-2.5 py-0.5 text-secondary font-semibold', TONE[tone])}>
      <span aria-hidden className="size-1.5 rounded-pill bg-current" />
      {children}
    </span>
  );
}

export function PageHead({ title, intro, children }: { title: string; intro?: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-page-title">{title}</h1>
        {intro && <p className="mt-2 max-w-prose text-text-muted">{intro}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Card({ title, aside, tint, children, className }: { title?: string; aside?: ReactNode; tint?: boolean; children: ReactNode; className?: string }) {
  return (
    <section className={clsx('min-w-0 rounded-lg border p-5', tint ? 'border-transparent bg-surface-muted' : 'border-border bg-surface', className)}>
      {title && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-section-title">{title}</h2>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-section-title">{title}</h2>
      {note && <p className="mt-1 max-w-prose text-secondary text-text-muted">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function Kpis({ items }: { items: { value: string; label: string; tone?: Tone }[] }) {
  return (
    <dl className="mb-6 grid grid-cols-2 gap-x-4 border-b border-t-2 border-b-border border-t-text sm:grid-cols-3 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none">
      {items.map((k) => (
        <div key={k.label} className="flex flex-col-reverse justify-end py-3.5">
          <dt className="text-secondary text-text-muted">{k.label}</dt>
          <dd className={clsx('font-heading text-page-title font-bold tabular-nums', k.tone === 'danger' && 'text-danger-text', k.tone === 'warning' && 'text-warning-text')}>
            {k.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export interface Column<T> {
  head: string;
  cell: (row: T) => ReactNode;
  num?: boolean;
}

/** Tabla con desplazamiento propio: a 390 px se desplaza la tabla, no la página. */
export function Table<T>({ caption, columns, rows, rowKey, empty }: { caption: string; columns: Column<T>[]; rows: T[]; rowKey: (row: T, i: number) => string; empty: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label={caption}>
      <table className="w-full border-collapse text-body">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.head} scope="col" className={clsx('whitespace-nowrap border-b border-border px-2.5 py-2 text-secondary font-semibold text-text-muted', c.num ? 'text-right' : 'text-left')}>
                {c.head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={rowKey(r, i)} className="hover:bg-surface-muted">
              {columns.map((c) => (
                <td key={c.head} className={clsx('border-b border-border px-2.5 py-2.5 align-top', c.num && 'whitespace-nowrap text-right tabular-nums')}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-border-strong px-6 py-7 text-center text-text-muted">{children}</div>;
}

export function Code({ children }: { children: ReactNode }) {
  return <code className="break-words rounded-sm bg-surface-muted px-1 font-mono text-secondary">{children}</code>;
}

export function Tag({ children }: { children: ReactNode }) {
  return <span className="inline-block rounded-sm bg-accent px-1.5 text-secondary font-semibold text-on-accent">{children}</span>;
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-2.5">
      {items.map(([k, v]) => (
        <div key={k} className="flex flex-wrap justify-between gap-x-4">
          <dt className="text-text-muted">{k}</dt>
          <dd className="min-w-0 break-words font-semibold">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const BASE = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-md border px-3.5 py-2 text-body font-medium disabled:cursor-not-allowed disabled:opacity-50';
export const buttonClass = {
  primary: clsx(BASE, 'border-action-primary bg-action-primary text-on-action-primary hover:bg-action-primary-hover'),
  secondary: clsx(BASE, 'border-border-strong bg-surface text-text hover:bg-surface-muted'),
  danger: clsx(BASE, 'border-danger-text bg-surface text-danger-text hover:bg-danger-subtle'),
};

export const inputClass = 'min-h-11 w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-input text-text';

export function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-secondary font-semibold">{label}</label>
      {children}
      {hint && <p id={`${id}-hint`} className="text-secondary text-text-muted">{hint}</p>}
    </div>
  );
}
