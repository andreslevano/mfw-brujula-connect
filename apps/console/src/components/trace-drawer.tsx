import type { LineageRow } from '@brujula/shared';
import type { Role } from '@brujula/shared/domain';
import { fmtDateTime, fmtMs, maskEmail, maskKey } from '@/lib/format';
import { Code, Empty } from './ui';
import { Drawer } from './ui/drawer';
import { ResultPill } from './ui/status';

const STEP: Record<string, string> = {
  recepcion: 'Origen', lectura_erp: 'Lectura del ERP', qaqc: 'Canonización y QAQC', enrutado: 'Enrutado', entrega: 'Entrega', escritura_erp: 'Escritura en el ERP',
};
const SHOWN = 200;

export function TraceDrawer({ traceId, steps, role, closeHref }: { traceId: string; steps: LineageRow[]; role: Role; closeHref: string }) {
  const first = steps[0] ? Date.parse(steps[0].ts) : 0;
  return (
    <Drawer title="Traza del registro" closeHref={closeHref}>
      <p className="mb-5 text-secondary text-text-muted">Identificador: <Code>{traceId}</Code></p>
      {!steps.length && <Empty>No hay datos de esta traza.</Empty>}
      <ol className="grid gap-5 border-l-2 border-border pl-5">
        {steps.slice(0, SHOWN).map((s, i) => (
          <li key={i} className="grid gap-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-subsection font-semibold">{STEP[s.action] ?? s.action.replace(/_/g, ' ')}</h3>
              <ResultPill result={s.result} />
            </div>
            <p className="text-secondary tabular-nums text-text-muted">{fmtDateTime(s.ts)} · +{fmtMs(Date.parse(s.ts) - first)} · {s.component}</p>
            {s.object && <p>{s.object} {maskKey(role, s.object, s.object_key)}</p>}
            {(s.target_system || s.target_field) && <p>{[s.source_field, [s.target_system, s.target_field].filter(Boolean).join(': ')].filter(Boolean).join(' → ')}{s.http_status ? ` · HTTP ${s.http_status}` : ''}</p>}
            {s.payload_sha256 && <p className="text-secondary">SHA-256 <Code>{s.payload_sha256.slice(0, 16)}…</Code></p>}
            {s.actor !== 'sistema' && <p className="text-secondary">Por {s.actor.includes('@') ? maskEmail(role, s.actor) : s.actor}</p>}
          </li>
        ))}
      </ol>
      {steps.length > SHOWN && <p className="mt-4 text-secondary">Se muestran los primeros {SHOWN} pasos de {steps.length}.</p>}
    </Drawer>
  );
}
