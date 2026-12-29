import { connectionSchema, systemSchema, typeMeta, versionSchema, type ConnectorTypeId } from '@brujula/config';
import { erpConnectionSchema, type AccessEvent } from '@brujula/shared';
import { listPlatformTeam, type TeamMember } from './platform-team';
import { services } from './server';
import { authorize, type Session } from './session';

/**
 * Lo que la plataforma ve de todos los clientes (diseño §7, plan PR 11): configuración, estado y recuentos, nunca
 * credenciales, payloads ni valores de cuarentena. Cada lectura deja antes su evento en `audit.access_events`: si no
 * se puede registrar, no se enseña nada.
 */
export type PlatformView = 'plataforma.clientes' | 'plataforma.conexiones' | 'plataforma.salud' | 'plataforma.accesos' | 'plataforma.equipo';

async function audited<T>(view: PlatformView, input: { customerId?: string | null; filters?: Record<string, string | undefined> }, load: () => Promise<T[]>): Promise<{ session: Session; rows: T[] }> {
  const session = await authorize('plataforma.ver');
  const rows = await load();
  const filters = Object.entries(input.filters ?? {}).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('&');
  await services().access.record({
    actor_uid: session.uid, actor_email: session.email, actor_role: session.role, view,
    customer_id: input.customerId ?? null, filters: filters || null, results: rows.length,
  });
  return { session, rows };
}

const label = (type: string): string => {
  try {
    return typeMeta(type as ConnectorTypeId).label;
  } catch {
    return type;
  }
};

async function customerNames(): Promise<Map<string, string>> {
  return new Map((await services().db.customers.limit(500).get()).docs.map((d) => [d.id, d.data().name]));
}

/** La lista de clientes de la plataforma: el registro de la vista, con cuántos se ven. */
export async function recordCustomersView(count: number): Promise<void> {
  await audited('plataforma.clientes', {}, async () => Array.from({ length: count }));
}

export interface PlatformConnection {
  id: string;
  customerId: string;
  customer: string;
  name: string;
  source: string;
  sourceType: string;
  targets: { name: string; type: string }[];
  status: string;
  publishedVersion: number | null;
  updatedAt: string;
}
export interface ConnectionFilters { cliente?: string; origen?: string; destino?: string; estado?: string }

/** Conexiones de todos los clientes, con filtros por cliente, tipo de origen, tipo de destino y estado. */
export async function platformConnections(f: ConnectionFilters): Promise<{ rows: PlatformConnection[]; customers: [string, string][]; types: [string, string][] }> {
  const { db } = services();
  const names = await customerNames();
  const types = new Map<string, string>();
  const { rows } = await audited('plataforma.conexiones', { customerId: f.cliente ?? null, filters: { ...f } }, async () => {
    const [conns, systems] = await Promise.all([db.fs.collection('connections').limit(1000).get(), db.fs.collection('systems').limit(2000).get()]);
    const sys = new Map(systems.docs.flatMap((d) => {
      const s = systemSchema.safeParse(d.data());
      return s.success ? [[d.id, { name: s.data.name, type: s.data.type }] as const] : [];
    }));
    const out: PlatformConnection[] = [];
    for (const d of conns.docs) {
      const c = connectionSchema.safeParse(d.data());
      if (!c.success) continue;
      const source = sys.get(c.data.source_system_id);
      let targets: { name: string; type: string }[] = [];
      if (c.data.published_version) {
        const v = versionSchema.safeParse((await d.ref.collection('versions').doc(String(c.data.published_version)).get()).data());
        targets = v.success ? v.data.spec.targets.map((t) => ({ name: sys.get(t.system_id)?.name ?? t.target_id, type: sys.get(t.system_id)?.type ?? t.target_id })) : [];
      }
      for (const t of [source?.type, ...targets.map((x) => x.type)]) if (t) types.set(t, label(t));
      out.push({
        id: d.id, customerId: c.data.customer_id, customer: names.get(c.data.customer_id) ?? c.data.customer_id, name: c.data.name,
        source: source?.name ?? '—', sourceType: source?.type ?? '', targets: targets.map((t) => ({ ...t, type: t.type })),
        status: c.data.status, publishedVersion: c.data.published_version ?? null, updatedAt: c.data.updated_at,
      });
    }
    return out
      .filter((c) => (!f.cliente || c.customerId === f.cliente)
        && (!f.origen || c.sourceType === f.origen)
        && (!f.destino || c.targets.some((t) => t.type === f.destino))
        && (!f.estado || c.status === f.estado))
      .sort((a, b) => a.customer.localeCompare(b.customer) || a.name.localeCompare(b.name));
  });
  return { rows, customers: [...names.entries()].sort((a, b) => a[1].localeCompare(b[1])), types: [...types.entries()].sort((a, b) => a[1].localeCompare(b[1])) };
}

export const typeLabel = label;

export interface CustomerHealth {
  customerId: string;
  customer: string;
  quarantine: number;
  parked: number;
  failed: number;
  /** Entregas con error o rechazadas en las últimas 24 horas. */
  deliveryErrors: number;
  erpErrors: number;
  /** Claves de ERP y credenciales de sistemas que caducan en menos de 10 días. */
  expiring: number;
}

/** Salud de cada cliente: recuentos de lo que espera a alguien, nunca el contenido. */
export async function platformHealth(): Promise<CustomerHealth[]> {
  const { db, lineage } = services();
  const names = await customerNames();
  const { rows } = await audited('plataforma.salud', {}, async () => {
    const soon = new Date(Date.now() + 10 * 86_400_000).toISOString();
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const [q, p, f, tenants, erp, systems] = await Promise.all([
      db.quarantine.where('status', '==', 'abierta').get(),
      db.parked.get(),
      db.failedMessages.where('status', '==', 'pendiente').get(),
      db.tenants.get(),
      db.fs.collectionGroup('erp_connection').get(),
      db.fs.collection('systems').limit(2000).get(),
    ]);
    const tenantOwner = new Map(tenants.docs.map((t) => [t.id, t.data().customer_id]));
    const count = (docs: { data(): { customer_id?: string | null } }[], id: string): number => docs.filter((d) => d.data().customer_id === id).length;
    const out: CustomerHealth[] = [];
    for (const [id, name] of names) {
      const stats = await lineage.destinations(since, id);
      const erpOf = erp.docs.filter((d) => tenantOwner.get(d.ref.parent.parent?.id ?? '') === id).flatMap((d) => erpConnectionSchema.safeParse(d.data()).data ?? []);
      const sysOf = systems.docs.flatMap((d) => systemSchema.safeParse(d.data()).data ?? []).filter((s) => s.owner.customer_id === id && s.status === 'activo');
      out.push({
        customerId: id, customer: name,
        quarantine: count(q.docs, id), parked: count(p.docs, id), failed: count(f.docs, id),
        deliveryErrors: stats.reduce((n, s) => n + s.errors + s.rejected, 0),
        erpErrors: erpOf.filter((e) => e.status === 'error').length,
        expiring: erpOf.filter((e) => e.status !== 'revocado' && e.key_expires_at < soon).length
          + sysOf.filter((s) => s.auth.expires_at && s.auth.expires_at < soon).length,
      });
    }
    return out.sort((a, b) => a.customer.localeCompare(b.customer));
  });
  return rows;
}

/** Auditoría de accesos: quién de la plataforma ha mirado qué. Mirarla también queda registrado. */
export async function platformAccess(customerId?: string): Promise<AccessEvent[]> {
  const { rows } = await audited('plataforma.accesos', { customerId: customerId ?? null, filters: { cliente: customerId } }, () => services().access.query({ customerId, limit: 300 }));
  return rows;
}

/** Quién forma el equipo de la plataforma. */
export async function platformTeam(): Promise<{ session: Session; rows: TeamMember[] }> {
  return audited('plataforma.equipo', {}, () => listPlatformTeam(services().auth));
}
