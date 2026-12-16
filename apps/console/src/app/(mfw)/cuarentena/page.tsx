import { PRODUCT_LABEL } from '@brujula/shared/domain';
import type { Metadata } from 'next';
import { QuarantineList } from '@/components/quarantine-list';
import { Card, PageHead, Pill, Section, Table } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { reprocessGroup, retryParked } from '@/lib/actions';
import { listParked, listTenants, openQuarantine } from '@/lib/data';
import { fmtDateTime, fmtNumber, maskKey } from '@/lib/format';
import { can } from '@/lib/permissions';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Cuarentena y aparcados' };

export default async function Cuarentena() {
  const { role, customerId } = await requireCustomer();
  const [rows, parked, tenants] = await Promise.all([openQuarantine(customerId), listParked(customerId), listTenants(customerId)]);
  const names = new Map(tenants.map((t) => [t.id, t.name]));
  const byCause = new Map<string, number>();
  for (const r of rows) byCause.set(r.cause_group, (byCause.get(r.cause_group) ?? 0) + 1);
  const causes = [...byCause].sort((a, b) => b[1] - a[1]);
  return (
    <>
      <PageHead title="Cuarentena y aparcados" intro="Los registros en cuarentena necesitan una corrección. Los aparcados esperan a que exista otro registro y se reintentan solos cada 5 minutos, hasta 24 horas." />
      {causes.length > 0 && (
        <Card title="Por causa" tint>
          <ul className="grid gap-3">
            {causes.map(([cause, count]) => (
              <li key={cause} className="flex flex-wrap items-center justify-between gap-3">
                <span><strong>{cause}</strong> · {fmtNumber(count)}</span>
                {can(role, 'cuarentena.reprocesar_lote') && <ActionForm action={reprocessGroup} label="Reprocesar grupo" hidden={{ cause }} />}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Section title="En cuarentena"><QuarantineList rows={rows} role={role} tenantNames={names} /></Section>
      <Section title="Aparcados">
        <Table
          caption="Documentos aparcados"
          rows={parked}
          rowKey={(p) => p.id}
          empty="No hay documentos aparcados."
          columns={[
            { head: 'Documento', cell: (p) => <><strong>{maskKey(role, p.object, p.document_key)}</strong><p className="text-secondary text-text-muted">{p.object} · {names.get(p.tenant_id) ?? p.tenant_id}</p></> },
            { head: 'Producto', cell: (p) => PRODUCT_LABEL[p.product] },
            { head: 'Espera a', cell: (p) => `${p.waits_for.object} ${p.waits_for.key}` },
            { head: 'Estado', cell: (p) => <Pill tone={p.status === 'caducado' ? 'danger' : 'warning'}>{p.status === 'caducado' ? 'Caducado' : 'Esperando'}</Pill> },
            { head: 'Intentos', num: true, cell: (p) => fmtNumber(p.attempts) },
            { head: 'Próximo intento', cell: (p) => (p.status === 'caducado' ? '—' : fmtDateTime(p.next_retry_at)) },
            ...(can(role, 'cuarentena.gestionar') ? [{ head: 'Acción', cell: (p: (typeof parked)[number]) => <ActionForm action={retryParked} label="Reintentar ahora" hidden={{ id: p.id }} /> }] : []),
          ]}
        />
      </Section>
    </>
  );
}
