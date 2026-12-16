import type { Quarantine } from '@brujula/shared';
import { PRODUCT_LABEL, type Role } from '@brujula/shared/domain';
import { discardQuarantine, reprocessQuarantine } from '@/lib/actions';
import { ruleTitle, type WithId } from '@/lib/data';
import { fmtDateTime, fmtPercent, maskKey } from '@/lib/format';
import { can } from '@/lib/permissions';
import { Table, Tag } from './ui';
import { ActionForm } from './ui/action-form';

export function QuarantineList({ rows, role, tenantNames }: { rows: WithId<Quarantine>[]; role: Role; tenantNames?: Map<string, string> }) {
  const manage = can(role, 'cuarentena.gestionar');
  return (
    <Table
      caption="Registros en cuarentena"
      rows={rows}
      rowKey={(q) => q.id}
      empty="No hay registros en cuarentena."
      columns={[
        { head: 'Registro', cell: (q) => <><strong>{maskKey(role, q.object, q.object_key)}</strong><p className="text-secondary text-text-muted">{q.object}{tenantNames ? ` · ${tenantNames.get(q.tenant_id) ?? q.tenant_id}` : ''}</p></> },
        { head: 'Regla', cell: (q) => <><Tag>{q.rule_id}</Tag> {ruleTitle(q.rule_id)}<p className="text-secondary text-text-muted">{q.message}{q.product ? ` Solo afecta a ${PRODUCT_LABEL[q.product]}.` : ''}</p></> },
        { head: 'Propuesta', cell: (q) => (q.ai_suggestion ? <>{q.ai_suggestion.text}<p className="text-secondary text-text-muted">Confianza: {fmtPercent(q.ai_suggestion.confidence)}</p></> : '—') },
        { head: 'Desde', cell: (q) => <span className="whitespace-nowrap">{fmtDateTime(q.created_at)}</span> },
        ...(manage
          ? [{
              head: 'Acciones',
              cell: (q: WithId<Quarantine>) => (
                <div className="flex flex-wrap gap-2">
                  {q.ai_suggestion?.patch && <ActionForm action={reprocessQuarantine} label="Aplicar propuesta" variant="primary" hidden={{ id: q.id, apply: '1' }} />}
                  <ActionForm action={reprocessQuarantine} label="Reprocesar" hidden={{ id: q.id }} />
                  <ActionForm action={discardQuarantine} label="Descartar" variant="danger" hidden={{ id: q.id }} confirm={{ title: 'Descartar el registro', body: 'No se entregará esta versión. Si el registro cambia en el ERP, se volverá a procesar.' }} />
                </div>
              ),
            }]
          : []),
      ]}
    />
  );
}
