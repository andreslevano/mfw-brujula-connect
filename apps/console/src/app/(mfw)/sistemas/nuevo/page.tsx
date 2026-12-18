import { CATALOG, visibleTo } from '@brujula/shared/catalog';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Card, Field, inputClass, PageHead } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { createSystemAction } from '@/lib/actions';
import { listTenants } from '@/lib/data';
import { can } from '@/lib/permissions';
import { requireCustomer } from '@/lib/session';
import { SYSTEM_FORMS } from '@/lib/system-forms';

export const metadata: Metadata = { title: 'Añadir sistema' };

/** Alta de un sistema del catálogo (plan, PR 10). Solo para el administrador del cliente y tipos disponibles. */
export default async function NuevoSistema({ searchParams }: { searchParams: { tipo?: string } }) {
  const session = await requireCustomer();
  if (!can(session.role, 'sistemas.gestionar')) redirect('/sistemas');
  const entry = CATALOG.find((e) => e.type === searchParams.tipo && e.status === 'LIVE' && visibleTo(e, session.customerId));
  const spec = entry ? SYSTEM_FORMS[entry.type] : undefined;
  if (!entry || !spec) notFound();
  const tenants = await listTenants(session.customerId);

  return (
    <>
      <PageHead title={`Añadir ${entry.name}`} intro="Primero los datos de conexión. La credencial se guarda en el paso siguiente, y no se vuelve a mostrar." />
      <p className="mb-4"><Link className="text-link underline" href="/sistemas">Volver a sistemas</Link></p>
      <Card title="Datos del sistema" className="max-w-2xl">
        <ActionForm action={createSystemAction} label="Añadir sistema" variant="primary" hidden={{ type: entry.type }}>
          <Field id="sys-name" label="Nombre" hint="Para reconocerlo en la consola. Por ejemplo, el nombre de la empresa o del entorno.">
            <input id="sys-name" name="name" required maxLength={120} autoComplete="off" defaultValue={entry.name} className={inputClass} />
          </Field>
          {spec.config.map((f) => (
            <Field key={f.name} id={`sys-${f.name}`} label={f.label} hint={f.hint}>
              <input id={`sys-${f.name}`} name={f.name} type={f.type ?? 'text'} required autoComplete="off" className={inputClass} />
            </Field>
          ))}
          {tenants.length > 0 && (
            <Field id="sys-tenant" label="Cliente final (opcional)" hint="Si el sistema es de uno de tus clientes finales. Déjalo vacío si es tuyo.">
              <select id="sys-tenant" name="tenant" defaultValue="" className={inputClass}>
                <option value="">Ninguno: es de mi empresa</option>
                {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
          )}
        </ActionForm>
      </Card>
    </>
  );
}
