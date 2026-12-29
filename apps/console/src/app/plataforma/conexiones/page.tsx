import type { Metadata } from 'next';
import { buttonClass, Field, inputClass, PageHead, Pill, Table, Tag, type Tone } from '@/components/ui';
import { fmtDateTime } from '@/lib/format';
import { platformConnections, typeLabel, type ConnectionFilters } from '@/lib/platform';

export const metadata: Metadata = { title: 'Conexiones de todos los clientes' };

const STATUS: Record<string, [string, Tone]> = { publicada: ['Publicada', 'success'], borrador: ['Sin publicar', 'info'], desactivada: ['Desactivada', 'neutral'] };
const pick = (v: string | string[] | undefined): string | undefined => (typeof v === 'string' && /^[\w-]{1,80}$/.test(v) ? v : undefined);

/** Conexiones de todos los clientes (plan, PR 11): qué lee cada una, a qué entrega y en qué estado está. Solo lectura. */
export default async function PlatformConnections({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const f: ConnectionFilters = { cliente: pick(searchParams.cliente), origen: pick(searchParams.origen), destino: pick(searchParams.destino), estado: pick(searchParams.estado) };
  const { rows, customers, types } = await platformConnections(f);
  return (
    <>
      <PageHead title="Conexiones" intro="Las conexiones de todos los clientes, con su origen, sus destinos y su estado. Solo lectura: los cambios los hace cada cliente." />
      <form method="get" className="mb-5 grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto]">
        <Field id="f-cliente" label="Cliente">
          <select id="f-cliente" name="cliente" defaultValue={f.cliente ?? ''} className={inputClass}>
            <option value="">Todos</option>
            {customers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </Field>
        <Field id="f-origen" label="Origen">
          <select id="f-origen" name="origen" defaultValue={f.origen ?? ''} className={inputClass}>
            <option value="">Todos</option>
            {types.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </Field>
        <Field id="f-destino" label="Destino">
          <select id="f-destino" name="destino" defaultValue={f.destino ?? ''} className={inputClass}>
            <option value="">Todos</option>
            {types.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </Field>
        <Field id="f-estado" label="Estado">
          <select id="f-estado" name="estado" defaultValue={f.estado ?? ''} className={inputClass}>
            <option value="">Todos</option>
            {Object.entries(STATUS).map(([id, [name]]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </Field>
        <button type="submit" className={buttonClass.secondary}>Filtrar</button>
      </form>
      <Table
        caption="Conexiones de todos los clientes"
        rows={rows}
        rowKey={(c) => c.id}
        empty="Ninguna conexión con estos filtros."
        columns={[
          { head: 'Cliente', cell: (c) => <span className="grid"><strong>{c.customer}</strong><Tag>{c.customerId}</Tag></span> },
          { head: 'Conexión', cell: (c) => <span className="grid"><span className="font-semibold">{c.name}</span><Tag>{c.id}</Tag></span> },
          { head: 'Origen', cell: (c) => <span className="grid">{c.source}<span className="text-secondary text-text-muted">{c.sourceType ? typeLabel(c.sourceType) : '—'}</span></span> },
          { head: 'Destinos', cell: (c) => (c.targets.length ? c.targets.map((t) => `${t.name} (${typeLabel(t.type)})`).join(', ') : '—') },
          { head: 'Estado', cell: (c) => { const [name, tone] = STATUS[c.status] ?? [c.status, 'neutral']; return <Pill tone={tone}>{c.publishedVersion ? `${name} · v${c.publishedVersion}` : name}</Pill>; } },
          { head: 'Cambiada', cell: (c) => <span className="whitespace-nowrap tabular-nums">{fmtDateTime(c.updatedAt)}</span> },
        ]}
      />
    </>
  );
}
