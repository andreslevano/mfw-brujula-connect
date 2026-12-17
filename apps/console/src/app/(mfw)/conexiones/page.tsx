import { catalogOf } from '@brujula/shared/catalog';
import { PRODUCTS } from '@brujula/shared/domain';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Kpis, PageHead, Table } from '@/components/ui';
import { ErpPill, ProvisionPill } from '@/components/ui/status';
import { listConnections, type ConnectionRow } from '@/lib/data';
import { fmtDateTime, fmtNumber } from '@/lib/format';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Conexiones' };

const BROKEN = new Set(['error', 'fallido', 'reintentando']);
const hasProblem = (c: ConnectionRow): boolean => c.erp?.status === 'error' || c.tenant.provisioning.some((p) => BROKEN.has(p.state));

/**
 * Conexiones del cliente de la sesión, solo lectura (plan, PR 9). Hoy cada conexión es la plantilla de §6.4: el Odoo
 * de un cliente final hacia los productos que tiene. El editor (crear, publicar, versiones) llega con el PR 10.
 */
export default async function Conexiones() {
  const { customerId } = await requireCustomer();
  const rows = await listConnections(customerId);
  const destinations = rows.reduce((n, c) => n + c.tenant.provisioning.filter((p) => p.state === 'activo').length, 0);
  const problems = rows.filter(hasProblem).length;

  return (
    <>
      <PageHead title="Conexiones" intro="De qué origen lee cada conexión, a qué destinos entrega y en qué estado está cada uno." />
      <Kpis
        items={[
          { value: fmtNumber(rows.length), label: 'Conexiones' },
          { value: fmtNumber(rows.filter((c) => c.erp?.status === 'conectado').length), label: 'Con el origen conectado' },
          { value: fmtNumber(destinations), label: 'Destinos activos' },
          { value: fmtNumber(problems), label: 'Con algún error', tone: problems ? 'danger' : undefined },
        ]}
      />
      <Table
        caption="Conexiones"
        rows={rows}
        rowKey={(c) => c.tenant.id}
        empty="Aún no tienes conexiones. Aparecen cuando un cliente final conecta su ERP o se le provisiona un producto."
        columns={[
          { head: 'Conexión', cell: (c) => <Link className="font-semibold text-link underline" href={`/clientes/${c.tenant.id}`}>{c.tenant.name}</Link> },
          { head: 'Origen', cell: (c) => (c.erp ? <span className="flex flex-wrap items-center gap-2">Odoo 19 <ErpPill status={c.erp.status} /></span> : <span className="text-text-muted">Sin conectar</span>) },
          {
            head: 'Destinos',
            cell: (c) => (
              <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
                {[...c.tenant.provisioning].sort((a, b) => PRODUCTS.indexOf(a.product) - PRODUCTS.indexOf(b.product)).map((p) => (
                  <li key={p.product} className="flex items-center gap-1.5 whitespace-nowrap">
                    {catalogOf(p.product)?.name ?? p.product} <ProvisionPill state={p.state} />
                  </li>
                ))}
              </ul>
            ),
          },
          { head: 'Último evento', cell: (c) => <span className="whitespace-nowrap tabular-nums">{fmtDateTime(c.erp?.last_event_at ?? null)}</span> },
        ]}
      />
    </>
  );
}
