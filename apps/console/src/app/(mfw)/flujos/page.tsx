import { tenantIdSchema } from '@brujula/shared/domain';
import type { Metadata } from 'next';
import Link from 'next/link';
import { TraceDrawer } from '@/components/trace-drawer';
import { actionLabel } from '@/components/history';
import { buttonClass, Code, Field, inputClass, PageHead, Table } from '@/components/ui';
import { RESULT, ResultPill } from '@/components/ui/status';
import { getTrace, keyHash, listFlows, listTenants } from '@/lib/data';
import { fmtDateTime, fmtMs, maskKey, tenantName } from '@/lib/format';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Flujos de datos' };
const FILTERS = ['entregado', 'sin_cambios', 'cuarentena', 'aparcado', 'descartado', 'error'];

export default async function Flujos({ searchParams }: { searchParams: { cliente?: string; resultado?: string; trace?: string; key?: string } }) {
  const { role, customerId } = await requireCustomer();
  const tenantId = tenantIdSchema.safeParse(searchParams.cliente).data;
  const result = FILTERS.find((f) => f === searchParams.resultado);
  const trace = /^[0-9a-f]{32}$/.test(searchParams.trace ?? '') ? searchParams.trace : undefined;
  const key = /^[0-9a-f]{16}$/.test(searchParams.key ?? '') ? (searchParams.key as string) : null;
  const [rows, tenants, steps] = await Promise.all([listFlows(customerId, { tenantId, result }), listTenants(customerId), trace ? getTrace(customerId, trace, key) : null]);
  const names = new Map(tenants.map((t) => [t.id, t.name]));
  const base = new URLSearchParams({ ...(tenantId ? { cliente: tenantId } : {}), ...(result ? { resultado: result } : {}) });
  const link = (extra: Record<string, string> = {}): string => {
    const q = new URLSearchParams({ ...Object.fromEntries(base), ...extra }).toString();
    return q ? `/flujos?${q}` : '/flujos';
  };
  return (
    <>
      <PageHead title="Flujos de datos" intro="Cada registro que sale de un ERP o vuelve de un producto. Abre la traza para ver su recorrido completo." />
      <form className="mb-5 flex flex-wrap items-end gap-3">
        <Field id="cliente" label="Cliente">
          <select id="cliente" name="cliente" defaultValue={tenantId ?? ''} className={inputClass}>
            <option value="">Todos</option>
            {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
        <Field id="resultado" label="Resultado">
          <select id="resultado" name="resultado" defaultValue={result ?? ''} className={inputClass}>
            <option value="">Todos</option>
            {FILTERS.map((f) => <option key={f} value={f}>{RESULT[f]?.[0] ?? f}</option>)}
          </select>
        </Field>
        <button type="submit" className={`${buttonClass.secondary} min-h-11`}>Filtrar</button>
      </form>
      <Table
        caption="Flujos de datos"
        rows={rows}
        rowKey={(r, i) => `${r.trace_id}-${i}`}
        empty="No hay flujos con estos filtros."
        columns={[
          { head: 'Hora', cell: (r) => <span className="whitespace-nowrap tabular-nums">{fmtDateTime(r.ts)}</span> },
          { head: 'Cliente', cell: (r) => tenantName(names, r.tenant_id) },
          { head: 'Objeto', cell: (r) => <>{r.object ?? actionLabel(r.action)}{r.object_key && <p className="text-secondary text-text-muted">{maskKey(role, r.object, r.object_key)}</p>}</> },
          { head: 'Destino', cell: (r) => (r.action === 'qaqc' ? 'Validación' : (r.target_system ?? '—')) },
          { head: 'Resultado', cell: (r) => <ResultPill result={r.result} /> },
          { head: 'Latencia', num: true, cell: (r) => fmtMs(r.latencyMs) },
          { head: 'Traza', cell: (r) => <Link scroll={false} className="underline underline-offset-4" href={link({ trace: r.trace_id, ...(r.object_key ? { key: keyHash(r.object_key) } : {}) })}><Code>{r.trace_id.slice(0, 12)}</Code><span className="sr-only">: ver traza de {r.object ?? r.action}</span></Link> },
        ]}
      />
      {steps && trace && <TraceDrawer key={trace + (key ?? '')} traceId={trace} steps={steps} role={role} closeHref={link()} />}
    </>
  );
}
