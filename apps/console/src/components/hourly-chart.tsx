'use client';

import clsx from 'clsx';
import { useState } from 'react';
import { fmtNumber } from '@/lib/format';

const range = (h: number): string => `${String(h).padStart(2, '0')}:00 a ${String(h).padStart(2, '0')}:59`;

/** Entregas por hora. Una sola serie: no necesita leyenda; la hora punta lleva su cifra y hay tabla alternativa. */
export function HourlyChart({ byHour }: { byHour: number[] }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(...byHour, 1);
  const peak = byHour.indexOf(Math.max(...byHour));
  const shown = active ?? peak;
  return (
    <div>
      <p className="mb-3 text-secondary text-text-muted" aria-live="polite">
        {active === null ? 'Hora punta: ' : ''}
        <span className="font-semibold tabular-nums text-text">{fmtNumber(byHour[shown] ?? 0)} entregas</span> de {range(shown)}
      </p>
      <div className="flex h-40 items-end gap-0.5 border-b border-border" role="img" aria-label={`Entregas por hora. Máximo de ${fmtNumber(byHour[peak] ?? 0)} de ${range(peak)}.`} onMouseLeave={() => setActive(null)}>
        {byHour.map((n, h) => (
          <div key={h} className="flex h-full flex-1 items-end" onMouseEnter={() => setActive(h)} onClick={() => setActive(h)}>
            <div
              className={clsx('mx-auto w-full max-w-6 rounded-t-sm', h === peak ? 'bg-chart-peak' : 'bg-chart-bar', active !== null && active !== h && 'opacity-60')}
              style={{ height: n ? `${Math.max(2, (n / max) * 100)}%` : 0 }}
            />
          </div>
        ))}
      </div>
      <div aria-hidden className="mt-1 flex justify-between text-secondary tabular-nums text-text-muted">
        {[0, 6, 12, 18].map((h) => <span key={h} className="w-1/4">{String(h).padStart(2, '0')} h</span>)}
      </div>
      <details className="mt-2 text-secondary">
        <summary className="cursor-pointer text-text-muted">Ver como tabla</summary>
        <table className="mt-2 w-full max-w-xs tabular-nums">
          <thead><tr><th scope="col" className="text-left">Hora</th><th scope="col" className="text-right">Entregas</th></tr></thead>
          <tbody>
            {byHour.map((n, h) => n > 0 && <tr key={h}><td>{range(h)}</td><td className="text-right">{fmtNumber(n)}</td></tr>)}
          </tbody>
        </table>
      </details>
    </div>
  );
}
