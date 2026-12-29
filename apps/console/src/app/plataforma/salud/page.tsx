import type { Metadata } from 'next';
import { Kpis, PageHead, Pill, Table } from '@/components/ui';
import { fmtNumber } from '@/lib/format';
import { platformHealth, type CustomerHealth } from '@/lib/platform';

export const metadata: Metadata = { title: 'Salud de los clientes' };

/** Lo que espera a una persona. Los aparcados no: se reintentan solos. */
const problems = (h: CustomerHealth): number => h.deliveryErrors + h.erpErrors + h.failed + h.expiring + h.quarantine;
const n = (v: number) => <span className="tabular-nums">{fmtNumber(v)}</span>;

/** Salud de todos los clientes (plan, PR 11): lo que espera a alguien en cada uno. Solo recuentos. */
export default async function PlatformHealth() {
  const rows = await platformHealth();
  const total = (k: keyof Omit<CustomerHealth, 'customerId' | 'customer'>): number => rows.reduce((s, r) => s + r[k], 0);
  return (
    <>
      <PageHead title="Salud" intro="Lo que espera a alguien en cada cliente: errores de entrega de las últimas 24 horas, entregas fallidas, cuarentena, aparcados, ERP con errores y credenciales a punto de caducar. Solo recuentos, nunca el contenido." />
      <Kpis
        items={[
          { value: fmtNumber(rows.length), label: 'Clientes' },
          { value: fmtNumber(rows.filter((r) => problems(r) > 0).length), label: 'Con algo pendiente', tone: rows.some((r) => problems(r) > 0) ? 'danger' : undefined },
          { value: fmtNumber(total('deliveryErrors')), label: 'Errores de entrega en 24 h' },
          { value: fmtNumber(total('expiring')), label: 'Credenciales que caducan en 10 días' },
        ]}
      />
      <Table
        caption="Salud por cliente"
        rows={rows}
        rowKey={(r) => r.customerId}
        empty="Todavía no hay clientes."
        columns={[
          { head: 'Cliente', cell: (r) => <strong>{r.customer}</strong> },
          { head: 'Estado', cell: (r) => (problems(r) ? <Pill tone="danger">Con pendientes</Pill> : <Pill tone="success">Sin pendientes</Pill>) },
          { head: 'Errores de entrega (24 h)', num: true, cell: (r) => n(r.deliveryErrors) },
          { head: 'Entregas fallidas', num: true, cell: (r) => n(r.failed) },
          { head: 'Cuarentena', num: true, cell: (r) => n(r.quarantine) },
          { head: 'Aparcados', num: true, cell: (r) => n(r.parked) },
          { head: 'ERP con error', num: true, cell: (r) => n(r.erpErrors) },
          { head: 'Caducan en 10 días', num: true, cell: (r) => n(r.expiring) },
        ]}
      />
    </>
  );
}
