import { PRODUCT_LABEL } from '@brujula/shared/domain';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHead, Table } from '@/components/ui';
import { TenantPill } from '@/components/ui/status';
import { listTenants, openQuarantine } from '@/lib/data';
import { fmtDate, fmtNumber, fmtPercent } from '@/lib/format';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Clientes' };

export default async function Clientes() {
  const { customerId } = await requireCustomer();
  const [tenants, quarantine] = await Promise.all([listTenants(customerId), openQuarantine(customerId)]);
  return (
    <>
      <PageHead title="Clientes" intro="Se crean y se dan de baja desde el Odoo de MFW. Aquí se sigue su estado." />
      <Table
        caption="Clientes"
        rows={tenants}
        rowKey={(t) => t.id}
        empty="Todavía no hay clientes. Aparecen al marcarlos en el Odoo de MFW."
        columns={[
          { head: 'Cliente', cell: (t) => <Link className="font-semibold underline underline-offset-4" href={`/clientes/${t.id}`}>{t.name}</Link> },
          { head: 'Estado', cell: (t) => <TenantPill status={t.status} /> },
          { head: 'País', cell: (t) => t.country },
          { head: 'Productos', cell: (t) => t.contracted.map((p) => PRODUCT_LABEL[p]).join(', ') || '—' },
          { head: 'Calidad', num: true, cell: (t) => (t.lastLoad?.report ? fmtPercent(t.lastLoad.report.quality_pct) : '—') },
          { head: 'Cuarentena', num: true, cell: (t) => fmtNumber(quarantine.filter((q) => q.tenant_id === t.id).length) },
          { head: 'Alta', cell: (t) => <span className="whitespace-nowrap">{fmtDate(t.created_at)}</span> },
        ]}
      />
    </>
  );
}
