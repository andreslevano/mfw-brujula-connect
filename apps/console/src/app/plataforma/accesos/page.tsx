import type { Metadata } from 'next';
import { PageHead, Table, Tag } from '@/components/ui';
import { fmtDateTime } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/permissions';
import { platformAccess, type PlatformView } from '@/lib/platform';
import type { Role } from '@brujula/shared/domain';

export const metadata: Metadata = { title: 'Accesos de la plataforma' };

const VIEW: Record<PlatformView, string> = {
  'plataforma.clientes': 'Clientes', 'plataforma.conexiones': 'Conexiones', 'plataforma.salud': 'Salud', 'plataforma.accesos': 'Accesos', 'plataforma.equipo': 'Equipo',
};

/** Auditoría de accesos (plan, PR 11): quién de la plataforma miró qué, cuándo y con qué filtros. */
export default async function PlatformAccessLog() {
  const rows = await platformAccess();
  return (
    <>
      <PageHead title="Accesos" intro="Cada vez que alguien de la plataforma abre una de estas vistas queda aquí: quién, cuándo, qué vista, de qué cliente y con qué filtros. Los últimos 90 días; el registro completo se guarda cinco años." />
      <Table
        caption="Accesos de la plataforma"
        rows={rows}
        rowKey={(r) => `${r.ts}|${r.actor_uid}|${r.view}`}
        empty="Todavía no hay accesos registrados."
        columns={[
          { head: 'Cuándo', cell: (r) => <span className="whitespace-nowrap tabular-nums">{fmtDateTime(r.ts)}</span> },
          { head: 'Quién', cell: (r) => <span className="grid"><strong className="break-words">{r.actor_email}</strong><span className="text-secondary text-text-muted">{ROLE_LABEL[r.actor_role as Role] ?? r.actor_role}</span></span> },
          { head: 'Vista', cell: (r) => VIEW[r.view as PlatformView] ?? r.view },
          { head: 'Cliente', cell: (r) => (r.customer_id ? <Tag>{r.customer_id}</Tag> : 'Todos') },
          { head: 'Filtros', cell: (r) => r.filters ?? '—' },
          { head: 'Filas', num: true, cell: (r) => <span className="tabular-nums">{r.results ?? '—'}</span> },
        ]}
      />
    </>
  );
}
