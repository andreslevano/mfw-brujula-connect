import { API_PRODUCTS, PRODUCT_LABEL } from '@brujula/shared/domain';
import type { Metadata } from 'next';
import Link from 'next/link';
import { actionLabel } from '@/components/history';
import { Code, PageHead, Pill, Section, Table } from '@/components/ui';
import { ResultPill } from '@/components/ui/status';
import { getErpConnection, listTenants } from '@/lib/data';
import { daysUntil, fmtDate, fmtDateTime, tenantName } from '@/lib/format';
import { services } from '@/lib/server';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Seguridad' };

export default async function Seguridad() {
  const { customerId } = await requireCustomer();
  const { lineage } = services();
  const [tenants, events, deliveries] = await Promise.all([
    listTenants(customerId),
    lineage.query({ actions: ['webhook_rechazado', 'evento_seguridad', 'credencial_erp_registrada', 'credencial_erp_rotada', 'credencial_erp_revocada', 'credencial_erp_desactivada', 'sesiones_revocadas'], limit: 100 }),
    lineage.query({ actions: ['entrega', 'alta_producto'], limit: 500 }),
  ]);
  const erps = (await Promise.all(tenants.map(async (t) => ({ t, erp: await getErpConnection(customerId, t.id) })))).flatMap(({ t, erp }) => (erp ? [{ t, erp }] : []));
  const names = new Map(tenants.map((t) => [t.id, t.name]));
  return (
    <>
      <PageHead title="Seguridad" intro="Credenciales y eventos. Los secretos viven en Secret Manager y nunca se muestran aquí." />
      <Section title="Acceso a los productos" note="OAuth 2.0 con credenciales de cliente. Los tokens duran minutos y solo están en memoria.">
        <Table
          caption="Clientes OAuth"
          rows={[...API_PRODUCTS]}
          rowKey={(p) => p}
          empty=""
          columns={[
            { head: 'Producto', cell: (p) => <strong>{PRODUCT_LABEL[p]}</strong> },
            { head: 'Secreto', cell: (p) => <Code>{`oauth-${p}`}</Code> },
            { head: 'Último uso', cell: (p) => fmtDateTime(deliveries.find((d) => d.target_system === p)?.ts ?? null) },
          ]}
        />
      </Section>
      <Section title="Credenciales de ERP" note="Caducan a los 90 días y se rotan solas antes.">
        <Table
          caption="Credenciales de ERP"
          rows={erps}
          rowKey={(r) => r.t.id}
          empty="Ningún cliente ha conectado su ERP."
          columns={[
            { head: 'Cliente', cell: ({ t }) => <Link className="underline underline-offset-4" href={`/clientes/${t.id}?tab=erp`}>{t.name}</Link> },
            { head: 'Estado', cell: ({ erp }) => <Pill tone={erp.status === 'conectado' ? 'success' : erp.status === 'error' ? 'danger' : 'neutral'}>{erp.status === 'conectado' ? 'Conectado' : erp.status === 'error' ? 'Error' : 'Revocado'}</Pill> },
            { head: 'Creada', cell: ({ erp }) => fmtDate(erp.key_created_at) },
            { head: 'Caduca', cell: ({ erp }) => fmtDate(erp.key_expires_at) },
            { head: 'Días', num: true, cell: ({ erp }) => daysUntil(erp.key_expires_at) },
          ]}
        />
      </Section>
      <Section title="Eventos de seguridad">
        <Table
          caption="Eventos de seguridad"
          rows={events}
          rowKey={(_, i) => String(i)}
          empty="Sin eventos."
          columns={[
            { head: 'Fecha', cell: (e) => <span className="whitespace-nowrap">{fmtDateTime(e.ts)}</span> },
            { head: 'Evento', cell: (e) => actionLabel(e.action) },
            { head: 'Cliente', cell: (e) => tenantName(names, e.tenant_id) },
            { head: 'Resultado', cell: (e) => <ResultPill result={e.result} /> },
            { head: 'Origen', cell: (e) => e.component },
          ]}
        />
      </Section>
    </>
  );
}
