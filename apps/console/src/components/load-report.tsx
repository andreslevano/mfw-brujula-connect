import type { InitialLoad } from '@brujula/shared';
import { fmtDateTime, fmtNumber, fmtPercent } from '@/lib/format';
import { Facts, Pill } from './ui';

const STATUS = { en_curso: ['Leyendo el ERP', 'info'], validando: ['Validando', 'info'], completada: ['Completada', 'success'], fallida: ['Fallida', 'danger'] } as const;

export function LoadReport({ load }: { load: InitialLoad }) {
  const [label, tone] = STATUS[load.status];
  return (
    <>
      <Facts
        items={[
          ['Estado', <Pill key="s" tone={tone}>{label}</Pill>],
          ['Calidad', load.report ? fmtPercent(load.report.quality_pct) : '—'],
          ['Registros leídos', fmtNumber(load.counts.read)],
          ['Válidos', fmtNumber(load.counts.valid)],
          ['En cuarentena', fmtNumber(load.counts.quarantined)],
          ['Aparcados', fmtNumber(load.counts.parked)],
          ['Inicio', fmtDateTime(load.started_at)],
          ['Fin', fmtDateTime(load.finished_at)],
        ]}
      />
      {load.error && <p className="mt-3 text-danger-text">{load.error}</p>}
      {load.report && load.report.main_causes.length > 0 && (
        <>
          <h3 className="mb-1 mt-4 text-subsection font-semibold">Causas principales</h3>
          <ul className="grid gap-1">
            {load.report.main_causes.map((c) => <li key={c.cause} className="flex justify-between gap-4"><span>{c.cause}</span><span className="tabular-nums">{fmtNumber(c.count)}</span></li>)}
          </ul>
        </>
      )}
    </>
  );
}
