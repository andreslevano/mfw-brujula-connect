import { PRODUCT_LABEL, type Product } from '@brujula/shared/domain';
import type { Metadata } from 'next';
import { buttonClass, Card, Field, inputClass, Kpis, PageHead, Pill, Section, Table, type Tone } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { discardFailedAction, replayFailedAction, replayFailedTargetAction } from '@/lib/actions';
import { ENTITY_LABEL } from '@/lib/connection-options';
import { listFailed, listSystems, listTenants } from '@/lib/data';
import { fmtDateTime, fmtNumber, maskKey } from '@/lib/format';
import { can } from '@/lib/permissions';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Entregas fallidas' };

const STATES = ['pendiente', 'reenviado', 'descartado', 'todos'] as const;
const STATE_LABEL: Record<(typeof STATES)[number], string> = { pendiente: 'Pendientes', reenviado: 'Reenviados', descartado: 'Descartados', todos: 'Todos' };
const STATUS: Record<'pendiente' | 'reenviado' | 'descartado', [string, Tone]> = {
  pendiente: ['Pendiente', 'danger'],
  reenviado: ['Reenviado', 'info'],
  descartado: ['Descartado', 'neutral'],
};
const STEP: Record<string, string> = {
  'control.cliente': 'Alta o baja de cliente final',
  'data.erp.changed': 'Lectura del ERP',
  'data.material': 'Validación',
  'data.proveedor': 'Validación',
  'data.bom': 'Validación',
  'data.almacen': 'Validación',
  'data.resultado': 'Resultado de un producto',
  'data.writeback': 'Escritura en el ERP',
  'data.delivery': 'Entrega',
};

export default async function EntregasFallidas({ searchParams }: { searchParams: { estado?: string } }) {
  const { role, customerId } = await requireCustomer();
  const state = STATES.find((s) => s === searchParams.estado) ?? 'pendiente';
  const [all, tenants, systems] = await Promise.all([listFailed(customerId, 'todos'), listTenants(customerId), listSystems(customerId)]);
  const open = all.filter((r) => r.status === 'pendiente');
  // En "Pendientes" se queda también lo decidido en la última hora, con su estado: así se ve el resultado de cada acción.
  const recent = new Date(Date.now() - 3_600_000).toISOString();
  const rows = state === 'todos' ? all : state === 'pendiente' ? all.filter((r) => r.status === 'pendiente' || (r.decided_at ?? '') > recent) : all.filter((r) => r.status === state);
  const tenantName = new Map(tenants.map((t) => [t.id, t.name]));
  const targetName = (t: string | null): string => {
    if (!t) return 'Sin destino';
    if (t in PRODUCT_LABEL) return PRODUCT_LABEL[t as Product];
    return systems.find((s) => `t-${s.id.slice(4)}` === t)?.name ?? t;
  };
  const byTarget = new Map<string, number>();
  for (const r of open) byTarget.set(r.target_id ?? '', (byTarget.get(r.target_id ?? '') ?? 0) + 1);
  const manage = can(role, 'fallidos.gestionar');

  return (
    <>
      <PageHead
        title="Entregas fallidas"
        intro="Lo que falló 10 veces seguidas en algún paso y dejó de reintentarse. Corrige la causa (un destino caído, una credencial) y reenvíalo, o descártalo. Se recoge cada 5 minutos."
      />
      <Kpis items={[
        { value: fmtNumber(open.length), label: 'Pendientes', tone: open.length ? 'danger' : 'success' },
        ...[...byTarget].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t, n]) => ({ value: fmtNumber(n), label: targetName(t || null) })),
      ]} />
      {manage && byTarget.size > 0 && (
        <Card title="Por destino" tint>
          <ul className="grid gap-3">
            {[...byTarget].sort((a, b) => b[1] - a[1]).map(([t, n]) => (
              <li key={t} className="flex flex-wrap items-center justify-between gap-3">
                <span><strong>{targetName(t || null)}</strong> · <span className="tabular-nums">{fmtNumber(n)}</span> pendientes</span>
                <ActionForm
                  action={replayFailedTargetAction}
                  label="Reenviar todo"
                  hidden={{ target: t }}
                  confirm={{ title: `Reenviar lo pendiente de ${targetName(t || null)}`, body: 'Se vuelve a intentar cada mensaje, hasta 100 de una vez. Hazlo cuando la causa esté resuelta.' }}
                />
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Section title={STATE_LABEL[state]}>
        <form className="mb-4 flex flex-wrap items-end gap-3" method="get">
          <Field id="estado" label="Estado">
            <select id="estado" name="estado" defaultValue={state} className={inputClass}>
              {STATES.map((s) => <option key={s} value={s}>{STATE_LABEL[s]}</option>)}
            </select>
          </Field>
          <button type="submit" className={`${buttonClass.secondary} min-h-11`}>Filtrar</button>
        </form>
        <Table
          caption="Entregas fallidas"
          rows={rows}
          rowKey={(r) => r.id}
          empty={state === 'pendiente' ? 'Nada pendiente: todo lo que falló está resuelto.' : 'No hay mensajes en este estado.'}
          columns={[
            { head: 'Última vez', cell: (r) => fmtDateTime(r.last_failed_at) },
            {
              head: 'Qué falló',
              cell: (r) => (
                <>
                  <strong>{STEP[r.topic] ?? r.topic}{r.topic === 'data.delivery' ? ` a ${targetName(r.target_id)}` : ''}</strong>
                  <p className="text-secondary text-text-muted">
                    {r.object ? (ENTITY_LABEL[r.object as keyof typeof ENTITY_LABEL] ?? r.object) : '—'} · <span className="font-mono">{maskKey(role, r.object, r.object_key)}</span>
                  </p>
                </>
              ),
            },
            { head: 'Cliente final', cell: (r) => (r.tenant_id ? tenantName.get(r.tenant_id) ?? r.tenant_id : '—') },
            { head: 'Veces', num: true, cell: (r) => fmtNumber(r.times) },
            {
              head: 'Estado',
              cell: (r) => (
                <>
                  <Pill tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Pill>
                  {r.decided_by && <p className="text-secondary text-text-muted">{r.decided_by} · {fmtDateTime(r.decided_at)}</p>}
                </>
              ),
            },
            ...(manage
              ? [{
                head: 'Acción',
                // Decidido, los botones se quedan deshabilitados: así el mensaje de lo que se acaba de hacer sigue a la vista.
                cell: (r: (typeof rows)[number]) => !r.topic.startsWith('data.') ? <span className="text-secondary text-text-muted">Lo reenvía la plataforma</span> : (
                  <span className="flex flex-wrap gap-2">
                    <ActionForm action={replayFailedAction} label="Reenviar" hidden={{ id: r.id }} disabled={r.status !== 'pendiente'} />
                    <ActionForm action={discardFailedAction} label="Descartar" variant="danger" hidden={{ id: r.id }} disabled={r.status !== 'pendiente'} confirm={{ title: 'Descartar el mensaje', body: 'No se volverá a intentar. El registro llegará a su destino solo si cambia en el origen.' }} />
                  </span>
                ),
              }]
              : []),
          ]}
        />
      </Section>
    </>
  );
}
