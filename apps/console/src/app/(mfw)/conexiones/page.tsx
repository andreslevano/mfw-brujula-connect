import { catalogOf } from '@brujula/shared/catalog';
import { PRODUCTS } from '@brujula/shared/domain';
import type { Metadata } from 'next';
import Link from 'next/link';
import { isSource, type ConnectorTypeId } from '@brujula/config';
import { Card, Field, inputClass, Kpis, PageHead, Pill, Section, Table } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { createConnectionAction } from '@/lib/actions';
import { ErpPill, ProvisionPill } from '@/components/ui/status';
import { breakers, destinationKey, destinationStats, listConfiguredConnections, listConnections, listDestinationRows, listFailed, listSystems, type ConnectionRow } from '@/lib/data';
import { DestinationFigures, DestinationPill, type DestinationHealthInput } from '@/components/destination-health';
import { can } from '@/lib/permissions';
import { fmtDateTime, fmtNumber } from '@/lib/format';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Conexiones' };

const BROKEN = new Set(['error', 'fallido', 'reintentando']);
const hasProblem = (c: ConnectionRow): boolean => c.erp?.status === 'error' || c.tenant.provisioning.some((p) => BROKEN.has(p.state));

/**
 * Conexiones del cliente de la sesión (plan, PR 9 y 10). Arriba, las configuradas desde la consola, con su editor;
 * abajo, las de la v1: el Odoo de cada cliente final hacia los productos que tiene contratados (plantilla de §6.4).
 */
export default async function Conexiones() {
  const session = await requireCustomer();
  const { customerId } = session;
  const [rows, configured, systems, destinationRows, stats, failed] = await Promise.all([
    listConnections(customerId), listConfiguredConnections(customerId), listSystems(customerId),
    listDestinationRows(customerId), destinationStats(customerId), listFailed(customerId),
  ]);
  const breakerOf = await breakers([...new Set(destinationRows.map((d) => d.target))]);
  const now = new Date().toISOString();
  const health = (d: (typeof destinationRows)[number]): DestinationHealthInput => ({
    stats: stats.get(destinationKey(d.tenantId, d.target)),
    waitingUntil: (breakerOf[d.target]?.open_until ?? '') > now ? breakerOf[d.target]?.open_until ?? null : null,
    failed: failed.filter((f) => f.target_id === d.target && f.tenant_id === d.tenantId).length,
    enabled: d.enabled,
  });
  const sources = systems.filter((s) => s.status === 'activo' && isSource(s.type as ConnectorTypeId));
  const edit = can(session.role, 'conexiones.editar');
  const destinations = rows.reduce((n, c) => n + c.tenant.provisioning.filter((p) => p.state === 'activo').length, 0);
  const problems = rows.filter(hasProblem).length;

  return (
    <>
      <PageHead title="Conexiones" intro="De qué origen lee cada conexión, a qué destinos entrega y en qué estado está cada uno." />
      <Section title="Estado por destino" note="Cada destino que recibe datos, con lo que ha pasado en las últimas 24 horas. Un destino en espera ha fallado 5 veces seguidas: lo suyo se guarda y se reintenta solo.">
        <Table
          caption="Estado por destino"
          rows={destinationRows}
          rowKey={(d) => d.key}
          empty="Ningún destino recibe datos todavía. Aparecen al publicar una conexión o al activar Avocat o Norte en un cliente final."
          columns={[
            { head: 'Destino', cell: (d) => <strong>{d.destination}</strong> },
            { head: 'De', cell: (d) => <span className="grid"><Link className="text-link underline" href={d.href}>{d.owner}</Link><span className="text-secondary text-text-muted">{d.via === 'v1' ? 'Cliente final, ruta de la v1' : 'Conexión configurada'}</span></span> },
            { head: 'Estado', cell: (d) => <DestinationPill {...health(d)} /> },
            { head: 'Últimas 24 h', cell: (d) => <DestinationFigures {...health(d)} /> },
          ]}
        />
      </Section>
      <Section title="Conexiones configuradas" note="Lo que se publica aquí decide qué envía cada origen configurado, a qué destinos y con qué campos y filtros.">
        <div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]">
          <Table
            caption="Conexiones configuradas"
            rows={configured}
            rowKey={(c) => c.id}
            empty="Aún no hay conexiones configuradas."
            columns={[
              { head: 'Conexión', cell: (c) => <Link className="font-semibold text-link underline" href={`/conexiones/${c.id}`}>{c.name}</Link> },
              { head: 'Origen', cell: (c) => c.source },
              {
                head: 'Estado',
                cell: (c) => (c.status === 'publicada'
                  ? <Pill tone="success">{`Publicada · v${c.published_version ?? ''}`}</Pill>
                  : c.status === 'desactivada' ? <Pill tone="neutral">Desactivada</Pill> : <Pill tone="info">Sin publicar</Pill>),
              },
            ]}
          />
          {edit && (
            <Card title="Nueva conexión">
              {sources.length ? (
                <ActionForm action={createConnectionAction} label="Crear conexión" variant="primary">
                  <Field id="con-name" label="Nombre">
                    <input id="con-name" name="name" required maxLength={120} autoComplete="off" className={inputClass} />
                  </Field>
                  <Field id="con-source" label="Origen">
                    <select id="con-source" name="source" required className={inputClass}>
                      {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </Field>
                </ActionForm>
              ) : (
                <p className="text-text-muted">Primero añade un origen desde <Link className="text-link underline" href="/sistemas">Sistemas</Link>.</p>
              )}
            </Card>
          )}
        </div>
      </Section>
      <h2 className="mb-3 mt-8 text-section-title">Por cliente final (v1)</h2>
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
