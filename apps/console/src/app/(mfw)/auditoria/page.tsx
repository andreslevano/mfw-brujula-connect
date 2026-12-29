import { tenantIdSchema } from '@brujula/shared/domain';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ConfigHistory } from '@/components/config-history';
import { History } from '@/components/history';
import { buttonClass, Field, inputClass, PageHead } from '@/components/ui';
import { configHistory, listTenants } from '@/lib/data';
import { services } from '@/lib/server';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Auditoría' };

export default async function Auditoria({ searchParams }: { searchParams: { cliente?: string; todo?: string; cambios?: string } }) {
  const { role, customerId } = await requireCustomer();
  const tenantId = tenantIdSchema.safeParse(searchParams.cliente).data;
  const all = searchParams.todo === '1';
  const allChanges = searchParams.cambios === 'todos';
  const [tenants, rows, changes] = await Promise.all([
    listTenants(customerId),
    services().lineage.query({ tenantId, limit: 300, excludeActions: all ? [] : ['qaqc', 'entrega', 'enrutado', 'recepcion', 'lectura_erp'] }),
    configHistory(customerId, { tenantId, limit: allChanges ? 200 : 21 }),
  ]);
  return (
    <>
      <PageHead title="Auditoría" intro="Registro que no se puede modificar ni borrar, conservado 5 años. Se muestran las 300 acciones más recientes." />
      <form className="mb-5 flex flex-wrap items-end gap-4">
        <Field id="cliente" label="Cliente">
          <select id="cliente" name="cliente" defaultValue={tenantId ?? ''} className={inputClass}>
            <option value="">Todos</option>
            {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="todo" value="1" defaultChecked={all} className="size-4" /> Incluir el movimiento de datos</label>
        <button type="submit" className={`${buttonClass.secondary} min-h-11`}>Filtrar</button>
      </form>
      <section className="grid gap-3">
        <h2 className="text-section-title">Cambios de configuración</h2>
        <p className="text-secondary text-text-muted">Sistemas, conexiones, destinos y rutas, con el antes y el después de cada campo. {allChanges ? 'Los 200 más recientes.' : 'Los 20 más recientes.'}</p>
        <ConfigHistory rows={allChanges ? changes : changes.slice(0, 20)} role={role} caption="Cambios de configuración" showObject />
        {!allChanges && changes.length > 20 && (
          <p><Link className="text-link underline" href={`/auditoria?${new URLSearchParams({ ...(tenantId ? { cliente: tenantId } : {}), ...(all ? { todo: '1' } : {}), cambios: 'todos' })}`}>Ver los 200 más recientes</Link></p>
        )}
      </section>
      <section className="mt-8 grid gap-3">
        <h2 className="text-section-title">Acciones</h2>
        <History rows={rows} role={role} tenantNames={new Map(tenants.map((t) => [t.id, t.name]))} />
      </section>
    </>
  );
}
