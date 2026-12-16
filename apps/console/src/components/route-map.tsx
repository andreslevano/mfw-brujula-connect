import { PRODUCT_LABEL } from '@brujula/shared/domain';
import clsx from 'clsx';
import Link from 'next/link';
import type { TenantRow } from '@/lib/data';
import { provisionLabel } from './ui/status';

/** Rutas cliente → productos, con el estado de cada una en texto. */
export function RouteMap({ tenants }: { tenants: TenantRow[] }) {
  return (
    <ul className="grid gap-3">
      {tenants.map((t) => (
        <li key={t.id} className="grid gap-2 border-b border-border pb-3 last:border-0 sm:grid-cols-[14rem_minmax(0,1fr)]">
          <Link href={`/clientes/${t.id}`} className="font-semibold underline-offset-4 hover:underline">{t.name}</Link>
          <div className="flex flex-wrap gap-2">
            {t.provisioning.map((p) => (
              <span key={p.product} className={clsx('rounded-pill border px-3 py-0.5 text-secondary', p.state === 'activo' ? 'border-transparent bg-accent text-on-accent' : ['error', 'fallido', 'reintentando'].includes(p.state) ? 'border-danger-text text-danger-text' : 'border-border-strong text-text-muted')}>
                <strong>{PRODUCT_LABEL[p.product]}</strong> · {provisionLabel(p.state)}
              </span>
            ))}
            {!t.provisioning.length && <span className="text-secondary text-text-muted">Sin productos contratados</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}
