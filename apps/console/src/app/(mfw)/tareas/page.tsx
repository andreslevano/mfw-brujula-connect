import { PRODUCT_LABEL } from '@brujula/shared/domain';
import type { Metadata } from 'next';
import { Card, Empty, PageHead, Section, Table } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { completeTask } from '@/lib/actions';
import { listTasks, listTenants } from '@/lib/data';
import { fmtDateTime, maskEmail } from '@/lib/format';
import { can } from '@/lib/permissions';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Tareas manuales' };

export default async function Tareas() {
  const { role, customerId } = await requireCustomer();
  const [tasks, tenants] = await Promise.all([listTasks(customerId), listTenants(customerId)]);
  const names = new Map(tenants.map((t) => [t.id, t.name]));
  const open = tasks.filter((t) => t.status === 'abierta');
  return (
    <>
      <PageHead title="Tareas manuales" intro="Altas y bajas en productos sin API. El producto queda activo o revocado cuando alguien cierra su tarea." />
      {open.length ? (
        <ul className="grid gap-4 lg:grid-cols-2">
          {open.map((t) => (
            <li key={t.id}>
              <Card title={t.title}>
                <p>{t.detail}</p>
                <p className="my-3 text-secondary text-text-muted">{names.get(t.tenant_id)} · {PRODUCT_LABEL[t.product]} · {t.kind === 'alta' ? 'Alta' : 'Baja'} · desde {fmtDateTime(t.created_at)}</p>
                {can(role, 'tareas.cerrar') && <ActionForm action={completeTask} label="Marcar como hecha" variant="primary" hidden={{ id: t.id }} confirm={{ title: 'Cerrar la tarea', body: `Confirma que la ${t.kind} en ${PRODUCT_LABEL[t.product]} ya está hecha. Brújula no puede comprobarlo.` }} />}
              </Card>
            </li>
          ))}
        </ul>
      ) : <Empty>No hay tareas abiertas.</Empty>}
      <Section title="Cerradas">
        <Table
          caption="Tareas cerradas"
          rows={tasks.filter((t) => t.status !== 'abierta')}
          rowKey={(t) => t.id}
          empty="Aún no se ha cerrado ninguna."
          columns={[
            { head: 'Tarea', cell: (t) => t.title },
            { head: 'Cliente', cell: (t) => names.get(t.tenant_id) ?? t.tenant_id },
            { head: 'Estado', cell: (t) => (t.status === 'hecha' ? 'Hecha' : 'Cancelada') },
            { head: 'Por', cell: (t) => (t.done_by?.includes('@') ? maskEmail(role, t.done_by) : (t.done_by ?? '—')) },
            { head: 'Fecha', cell: (t) => fmtDateTime(t.done_at) },
          ]}
        />
      </Section>
    </>
  );
}
