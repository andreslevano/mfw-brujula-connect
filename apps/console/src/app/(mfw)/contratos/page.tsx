import { DATA_CONTRACTS, ENTITY_INFO, entityFields, RETURN_CONTRACTS, type Entity } from '@brujula/canonical-model';
import { PRODUCT_LABEL, PRODUCTS } from '@brujula/shared/domain';
import type { Metadata } from 'next';
import { Card, Code, PageHead } from '@/components/ui';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Contratos de datos' };

export default async function Contratos() {
  await requireCustomer();
  return (
    <>
      <PageHead title="Contratos de datos" intro="Qué campos recibe cada producto. Todo lo que no aparece aquí se elimina antes de la entrega." />
      <div className="grid gap-5 lg:grid-cols-2">
        {PRODUCTS.map((p) => {
          const contract = Object.entries(p in DATA_CONTRACTS ? DATA_CONTRACTS[p as keyof typeof DATA_CONTRACTS] : {}) as [Entity, readonly string[]][];
          return (
            <Card key={p} title={PRODUCT_LABEL[p]}>
              {contract.length ? (
                <dl className="grid gap-4">
                  {contract.map(([e, fields]) => (
                    <div key={e}>
                      <dt className="font-semibold">{ENTITY_INFO[e].label}</dt>
                      <dd className="mt-1 flex flex-wrap gap-1.5">{fields.map((f) => <Code key={f}>{f}</Code>)}</dd>
                      <dd className="mt-1 text-secondary text-text-muted">No recibe: {entityFields(e).filter((f) => !fields.includes(f)).join(', ') || 'ningún campo excluido'}</dd>
                    </div>
                  ))}
                </dl>
              ) : <p className="text-text-muted">No recibe datos del ERP en esta versión.</p>}
              {RETURN_CONTRACTS[p] && <p className="mt-4 border-t border-border pt-3">Devuelve: {RETURN_CONTRACTS[p]?.map((e) => ENTITY_INFO[e].label).join(', ')}, solo en campos <Code>x_brujula_*</Code>.</p>}
            </Card>
          );
        })}
      </div>
    </>
  );
}
