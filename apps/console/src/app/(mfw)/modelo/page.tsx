import { CLASSIFICATION, ENTITIES, ENTITY_INFO, entityFields, NATURAL_KEY } from '@brujula/canonical-model';
import { PRODUCT_LABEL } from '@brujula/shared/domain';
import type { Metadata } from 'next';
import { Code, PageHead, Pill, Section, Table } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { decideMapping } from '@/lib/actions';
import { listMappings, listTenants } from '@/lib/data';
import { fmtPercent } from '@/lib/format';
import { can } from '@/lib/permissions';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Modelo canónico' };
const STATUS = { propuesto: ['Propuesto', 'warning'], aprobado: ['Aprobado', 'success'], rechazado: ['Rechazado', 'neutral'] } as const;

export default async function Modelo() {
  const { role, customerId } = await requireCustomer();
  const [mappings, tenants] = await Promise.all([listMappings(customerId), listTenants(customerId)]);
  const names = new Map(tenants.map((t) => [t.id, t.name]));
  const order = { propuesto: 0, rechazado: 1, aprobado: 2 };
  const fields = mappings.flatMap((m) => m.fields.map((f) => ({ ...f, m }))).sort((a, b) => order[a.status] - order[b.status]);
  const decide = can(role, 'mappings.decidir');
  return (
    <>
      <PageHead title="Modelo canónico" intro="El formato común al que se traduce cualquier ERP. En esta versión es de solo lectura; lo que se decide aquí son los mappings de cada cliente." />
      <Section title="Mappings por cliente" note="Los campos con menos de un 90 % de confianza no se envían hasta que alguien los apruebe.">
        <Table
          caption="Mappings"
          rows={fields}
          rowKey={(f) => `${f.m.id}-${f.source}-${f.canonical}`}
          empty="Aparecen al conectar el ERP de un cliente."
          columns={[
            { head: 'Cliente', cell: (f) => names.get(f.m.tenant_id) ?? f.m.tenant_id },
            { head: 'Entidad', cell: (f) => ENTITY_INFO[f.m.object as keyof typeof ENTITY_INFO]?.label ?? f.m.object },
            { head: 'Campo del ERP', cell: (f) => <Code>{f.source}</Code> },
            { head: 'Campo canónico', cell: (f) => <Code>{f.canonical}</Code> },
            { head: 'Producto', cell: (f) => PRODUCT_LABEL[f.m.product] },
            { head: 'Confianza', num: true, cell: (f) => fmtPercent(f.confidence) },
            { head: 'Estado', cell: (f) => <Pill tone={STATUS[f.status][1]}>{STATUS[f.status][0]}</Pill> },
            ...(decide
              ? [{
                  head: 'Decisión',
                  cell: (f: (typeof fields)[number]) => f.status !== 'propuesto' ? '—' : (
                    <div className="flex flex-wrap gap-2">
                      <ActionForm action={decideMapping} label="Aprobar" variant="primary" hidden={{ id: f.m.id, source: f.source, decision: 'aprobado' }} />
                      <ActionForm action={decideMapping} label="Rechazar" hidden={{ id: f.m.id, source: f.source, decision: 'rechazado' }} />
                    </div>
                  ),
                }]
              : []),
          ]}
        />
      </Section>
      <Section title="Entidades">
        <Table
          caption="Entidades"
          rows={[...ENTITIES]}
          rowKey={(e) => e}
          empty=""
          columns={[
            { head: 'Entidad', cell: (e) => <strong>{ENTITY_INFO[e].label}</strong> },
            { head: 'Clave natural', cell: (e) => <Code>{NATURAL_KEY[e]}</Code> },
            { head: 'Dueño', cell: (e) => ENTITY_INFO[e].owner },
            { head: 'Versión', cell: (e) => ENTITY_INFO[e].version },
            { head: 'Uso', cell: (e) => (ENTITY_INFO[e].phase === 1 ? 'En uso' : 'Fase 2') },
            { head: 'Campos', cell: (e) => entityFields(e).map((f) => (CLASSIFICATION[e][f] ? `${f} (${CLASSIFICATION[e][f] === 'pii' ? 'personal' : 'comercial'})` : f)).join(', ') },
          ]}
        />
      </Section>
    </>
  );
}
