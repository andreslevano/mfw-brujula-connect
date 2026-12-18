import { CATALOG, catalogOf, visibleTo, type CatalogEntry, type CatalogRole } from '@brujula/shared/catalog';
import { PRODUCTS, type Product } from '@brujula/shared/domain';
import type { Metadata } from 'next';
import Link from 'next/link';
import { buttonClass, Card, Empty, PageHead, Section } from '@/components/ui';
import { CatalogPill, ErpPill, SystemPill } from '@/components/ui/status';
import { listConnections, listSystems } from '@/lib/data';
import { can } from '@/lib/permissions';
import { SYSTEM_FORMS } from '@/lib/system-forms';
import { fmtDateTime, plural } from '@/lib/format';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Sistemas' };

const ROLE_TITLE: Record<CatalogRole, string> = { origen: 'Orígenes', destino: 'Destinos' };
const ORDER = { LIVE: 0, WAITING_API: 1, PLANNED: 2 } as const;

/**
 * Sistemas del cliente de la sesión y catálogo (plan, PR 9 y 10; ADR 0030). El administrador añade sistemas desde
 * el catálogo; el resto de roles solo los ve. Cada cliente ve solo su catálogo (C9).
 */
export default async function Sistemas() {
  const session = await requireCustomer();
  const { customerId } = session;
  const manage = can(session.role, 'sistemas.gestionar');
  const [connections, configured] = await Promise.all([listConnections(customerId), listSystems(customerId)]);
  const sources = connections.flatMap((c) => (c.erp ? [{ tenant: c.tenant, erp: c.erp }] : []));
  const inUse = PRODUCTS.flatMap((p) => {
    const active = connections.filter((c) => c.tenant.provisioning.some((x) => x.product === p && x.state === 'activo')).length;
    const total = connections.filter((c) => c.tenant.provisioning.some((x) => x.product === p)).length;
    const entry = catalogOf(p);
    return total && entry && visibleTo(entry, customerId) ? [{ product: p as Product, entry, active, total }] : [];
  });
  const catalog = CATALOG.filter((e) => visibleTo(e, customerId));

  return (
    <>
      <PageHead title="Sistemas" intro="Los sistemas de los que lees y a los que entregas, y lo que puedes añadir. Las credenciales nunca se muestran." />

      <Section title="Tus sistemas" note={manage ? 'Añade sistemas desde el catálogo de abajo.' : undefined}>
        {configured.length > 0 && (
          <ul className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {configured.map((sys) => (
              <li key={sys.id} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-border bg-surface p-4">
                <div className="min-w-0">
                  <Link className="font-semibold text-link underline" href={`/sistemas/${sys.id}`}>{sys.name}</Link>
                  <p className="text-secondary text-text-muted">{CATALOG.find((e) => e.type === sys.type)?.name ?? sys.type}</p>
                </div>
                <SystemPill system={sys} />
              </li>
            ))}
          </ul>
        )}
        {configured.length + sources.length + inUse.length === 0 ? (
          <Empty>Aún no tienes sistemas conectados.</Empty>
        ) : (
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title={`Orígenes (${sources.length})`}>
              {sources.length ? (
                <ul className="grid gap-3">
                  {sources.map(({ tenant, erp }) => (
                    <li key={tenant.id} className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3 last:border-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="font-semibold">Odoo 19 · <Link className="text-link underline" href={`/clientes/${tenant.id}?tab=erp`}>{tenant.name}</Link></p>
                        <p className="text-secondary text-text-muted">Último evento: {fmtDateTime(erp.last_event_at)}</p>
                      </div>
                      <ErpPill status={erp.status} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-text-muted">Ningún cliente final ha conectado su ERP.</p>
              )}
            </Card>
            <Card title={`Destinos (${inUse.length})`}>
              {inUse.length ? (
                <ul className="grid gap-3">
                  {inUse.map(({ product, entry, active, total }) => (
                    <li key={product} className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3 last:border-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="font-semibold">{entry.name}</p>
                        <p className="text-secondary text-text-muted tabular-nums">Activo en {active} de {plural(total, 'cliente final', 'clientes finales')}</p>
                      </div>
                      <CatalogPill status={entry.status} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-text-muted">Aún no entregas a ningún destino.</p>
              )}
            </Card>
          </div>
        )}
      </Section>

      <Section title="Catálogo" note="Los sistemas previstos o a la espera de la API del fabricante aún no se pueden añadir. Los nombres de terceros son marcas de sus dueños.">
        <div className="grid gap-6">
          {(['origen', 'destino'] as const).map((role) => (
            <CatalogGroup key={role} title={ROLE_TITLE[role]} manage={manage} entries={catalog.filter((e) => e.roles.includes(role)).sort((a, b) => ORDER[a.status] - ORDER[b.status])} />
          ))}
        </div>
      </Section>
    </>
  );
}

function CatalogGroup({ title, entries, manage }: { title: string; entries: CatalogEntry[]; manage: boolean }) {
  const id = `catalogo-${title.toLowerCase()}`;
  return (
    <div>
      <h3 id={id} className="text-subsection">
        {title} <span className="text-secondary font-normal text-text-muted tabular-nums">({entries.length})</span>
      </h3>
      <ul aria-labelledby={id} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {entries.map((e) => (
          <li key={e.type} className={`flex flex-wrap items-start justify-between gap-2 rounded-lg border border-border p-4 ${e.status === 'LIVE' ? 'bg-surface' : 'bg-surface-muted'}`}>
            <p className="font-semibold">{e.name}</p>
            <CatalogPill status={e.status} />
            {manage && e.status === 'LIVE' && SYSTEM_FORMS[e.type] && (
              <Link href={`/sistemas/nuevo?tipo=${e.type}`} className={`${buttonClass.secondary} w-full text-center`} aria-label={`Añadir ${e.name}`}>Añadir</Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
