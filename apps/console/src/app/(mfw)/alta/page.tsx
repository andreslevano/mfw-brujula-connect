import { PRODUCT_LABEL, PRODUCTS } from '@brujula/shared/domain';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Card, Field, inputClass, PageHead } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { simulateClient } from '@/lib/actions';
import { can } from '@/lib/permissions';
import { isDemo } from '@/lib/server';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Alta simulada' };

export default async function Alta() {
  const { role } = await requireCustomer();
  if (!isDemo() || !can(role, 'demo.alta')) notFound();
  return (
    <>
      <PageHead title="Alta simulada" intro="Solo en local. Crea el cliente en el Odoo de MFW falso, que envía a Brújula el mismo aviso firmado que enviaría el real." />
      <Card className="max-w-xl">
        <ActionForm action={simulateClient} label="Crear cliente" variant="primary">
          <Field id="name" label="Razón social"><input id="name" name="name" required minLength={2} className={inputClass} /></Field>
          <Field id="vat" label="Identificador fiscal" hint="Ejemplo válido para España: B99000457"><input id="vat" name="vat" required aria-describedby="vat-hint" className={inputClass} /></Field>
          <Field id="country" label="País">
            <select id="country" name="country" className={inputClass}>
              {[['ES', 'España'], ['CL', 'Chile'], ['PE', 'Perú'], ['CO', 'Colombia'], ['MX', 'México']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
          <Field id="email" label="Email del administrador"><input id="email" name="email" type="email" required className={inputClass} /></Field>
          <fieldset className="grid gap-1">
            <legend className="text-secondary font-semibold">Soluciones contratadas</legend>
            {PRODUCTS.map((p) => <label key={p} className="flex min-h-9 items-center gap-2"><input type="checkbox" name="products" value={p} className="size-4" /> {PRODUCT_LABEL[p]}</label>)}
          </fieldset>
        </ActionForm>
      </Card>
    </>
  );
}
