import type { LineageRow } from '@brujula/shared';
import type { Role } from '@brujula/shared/domain';
import { fmtDateTime, maskEmail, maskKey, tenantName } from '@/lib/format';
import { Code, Table } from './ui';
import { ResultPill } from './ui/status';

export const actionLabel = (a: string): string => a.charAt(0).toUpperCase() + a.slice(1).replace(/_/g, ' ');

export function History({ rows, role, tenantNames }: { rows: LineageRow[]; role: Role; tenantNames?: Map<string, string> }) {
  return (
    <Table
      caption="Registro de acciones"
      rows={rows}
      rowKey={(r, i) => `${r.trace_id}-${i}`}
      empty="Aún no hay acciones registradas."
      columns={[
        { head: 'Fecha', cell: (r) => <span className="whitespace-nowrap tabular-nums">{fmtDateTime(r.ts)}</span> },
        { head: 'Acción', cell: (r) => actionLabel(r.action) },
        ...(tenantNames ? [{ head: 'Cliente', cell: (r: LineageRow) => tenantName(tenantNames, r.tenant_id) }] : []),
        { head: 'Detalle', cell: (r) => [r.target_system, r.object, r.object_key && maskKey(role, r.object, r.object_key)].filter(Boolean).join(' · ') || '—' },
        { head: 'Resultado', cell: (r) => <ResultPill result={r.result} /> },
        { head: 'Quién', cell: (r) => (r.actor.includes('@') ? maskEmail(role, r.actor) : r.actor) },
        { head: 'Traza', cell: (r) => <Code>{r.trace_id.slice(0, 12)}</Code> },
      ]}
    />
  );
}
