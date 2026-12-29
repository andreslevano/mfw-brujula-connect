import {
  connectionIdSchema, connectionSchema, systemIdSchema, systemSchema, targetStateSchema, versionSchema,
  type Connection, type System, type TargetState, type Version,
} from '@brujula/config';
import { RULES, type RuleId } from '@brujula/canonical-model';
import { sha256Hex } from '@brujula/shared';
import type { Breaker, DestinationStats, ErpConnection, FailedMessage, InitialLoad, LineageRow, Mapping, Parked, Provisioning, Quarantine, Task, Tenant } from '@brujula/shared';
import { API_PRODUCTS, PRODUCT_LABEL, PRODUCTS, type Product } from '@brujula/shared/domain';
import { cache } from 'react';
import { services } from './server';

export type WithId<T> = T & { id: string };
const withId = <T extends object>(d: { id: string; data(): T }): WithId<T> => ({ id: d.id, ...d.data() });

export interface TenantRow extends WithId<Tenant> {
  provisioning: (Provisioning & { product: Product })[];
  lastLoad: WithId<InitialLoad> | null;
}

const byProduct = (a: { product: Product }, b: { product: Product }): number => PRODUCTS.indexOf(a.product) - PRODUCTS.indexOf(b.product);

async function enrich(t: WithId<Tenant>): Promise<TenantRow> {
  const { db } = services();
  const [prov, loads] = await Promise.all([db.provisioning(t.id).get(), db.initialLoads(t.id).orderBy('started_at', 'desc').limit(1).get()]);
  return {
    ...t,
    provisioning: prov.docs.map((d) => ({ product: d.id as Product, ...d.data() })).sort(byProduct),
    lastLoad: loads.docs[0] ? withId(loads.docs[0]) : null,
  };
}

/*
 * Aislamiento por cliente (ADR 0026, regla 13): toda lectura recibe el cliente de la sesión y solo devuelve lo suyo.
 * Se filtra al leer y no con `where`: hasta que la migración rellene `customer_id`, los documentos antiguos no lo
 * llevan y el esquema los lee como de MobilityForWork. Con la migración hecha, el filtro pasa a la consulta.
 */
const mine = <T extends { customer_id: string }>(customerId: string) => (d: T): boolean => d.customer_id === customerId;

export const listTenants = cache(async (customerId: string): Promise<TenantRow[]> => {
  const snap = await services().db.tenants.orderBy('name').get();
  return Promise.all(snap.docs.map(withId).filter(mine(customerId)).map(enrich));
});

export async function getTenant(customerId: string, id: string): Promise<TenantRow | null> {
  const d = await services().db.tenant(id).get();
  const data = d.data();
  return data && data.customer_id === customerId ? enrich({ id: d.id, ...data }) : null;
}

/** ¿Es este cliente final del cliente de la sesión? Lo usa toda acción que lo recibe de un formulario. */
export async function ownsTenant(customerId: string, tenantId: string): Promise<boolean> {
  return (await services().db.tenant(tenantId).get()).data()?.customer_id === customerId;
}

export async function getErpConnection(customerId: string, tenantId: string) {
  if (!(await ownsTenant(customerId, tenantId))) return null;
  return (await services().db.erpConnection(tenantId).get()).data() ?? null;
}

export const openQuarantine = cache(async (customerId: string, tenantId?: string): Promise<WithId<Quarantine>[]> => {
  let q = services().db.quarantine.where('status', '==', 'abierta');
  if (tenantId) q = q.where('tenant_id', '==', tenantId);
  return (await q.orderBy('updated_at', 'desc').limit(300).get()).docs.map(withId).filter(mine(customerId));
});

export const listParked = cache(async (customerId: string, tenantId?: string): Promise<WithId<Parked>[]> => {
  let q = services().db.parked.orderBy('created_at', 'desc');
  if (tenantId) q = q.where('tenant_id', '==', tenantId);
  return (await q.limit(300).get()).docs.map(withId).filter(mine(customerId));
});

export const listTasks = cache(async (customerId: string): Promise<WithId<Task>[]> =>
  (await services().db.tasks.orderBy('created_at', 'desc').limit(200).get()).docs.map(withId).filter(mine(customerId)),
);

export async function listMappings(customerId: string): Promise<WithId<Mapping>[]> {
  return (await services().db.mappings.get()).docs.map(withId).filter(mine(customerId));
}

export async function counts(customerId: string): Promise<{ quarantine: number; parked: number; tasks: number; failed: number }> {
  const { db } = services();
  const [q, p, t, f] = await Promise.all([
    db.quarantine.where('status', '==', 'abierta').get(),
    db.parked.get(),
    db.tasks.where('status', '==', 'abierta').get(),
    db.failedMessages.where('customer_id', '==', customerId).where('status', '==', 'pendiente').get(),
  ]);
  const n = (snap: { docs: { data(): { customer_id: string } }[] }): number => snap.docs.filter((d) => d.data().customer_id === customerId).length;
  return { quarantine: n(q), parked: n(p), tasks: n(t), failed: f.size };
}

/** Entregas fallidas del cliente, lo más reciente primero. Solo metadatos: el mensaje está en Storage. */
export async function listFailed(customerId: string, status: FailedMessage['status'] | 'todos' = 'pendiente'): Promise<(FailedMessage & { id: string })[]> {
  let q = services().db.failedMessages.where('customer_id', '==', customerId);
  if (status !== 'todos') q = q.where('status', '==', status);
  const snap = await q.limit(500).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => b.last_failed_at.localeCompare(a.last_failed_at));
}

/** Clave del estado por destino: cliente final (vacío si el origen es del propio cliente) y destino. */
export const destinationKey = (tenantId: string | null, target: string): string => `${tenantId ?? ''}|${target}`;

/** Entregas de las últimas 24 horas por cliente final y destino (estado por destino, plan PR 9). */
export const destinationStats = cache(async (customerId: string): Promise<Map<string, DestinationStats>> => {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const rows = await services().lineage.destinations(since, customerId);
  return new Map(rows.map((r) => [destinationKey(r.tenant_id, r.target), r]));
});

/** Estado del disyuntor de cada destino: abierto mientras `open_until` esté en el futuro. */
export async function breakers(targets: readonly string[]): Promise<Record<string, Breaker | null>> {
  const { db } = services();
  const snaps = await Promise.all(targets.map((t) => db.breaker(t).get()));
  return Object.fromEntries(targets.map((t, i) => [t, snaps[i]?.data() ?? null]));
}

/** Usuarios del cliente en Identity Platform. */
export async function listUsers(idpTenantId: string | null) {
  if (!idpTenantId) return [];
  const { users } = await services().auth.tenantManager().authForTenant(idpTenantId).listUsers(100);
  return users.map((u) => ({ id: u.uid, email: u.email ?? '', disabled: u.disabled, lastSignIn: u.metadata.lastSignInTime || null }));
}

export const ruleTitle = (id: string): string => RULES[id as RuleId]?.title ?? id;

const DELIVERED = ['entregado', 'duplicado', 'sin_cambios', 'ok'];

/** Resultado visible de un evento, a partir del lineage. */
const FLOW_ACTIONS = ['entrega', 'qaqc', 'escritura_erp', 'alta_producto', 'baja_producto'];
export interface FlowRow extends LineageRow {
  latencyMs: number | null;
}

export async function listFlows(customerId: string, filter: { tenantId?: string; result?: string }): Promise<FlowRow[]> {
  const { lineage } = services();
  const rows = await lineage.query({
    customerId,
    tenantId: filter.tenantId, actions: FLOW_ACTIONS, results: filter.result ? [filter.result] : undefined, limit: 600,
  });
  // `qaqc ok` no es un final: lo sigue su entrega.
  const seen = new Set<string>();
  const finals = rows.filter((r) => {
    if (r.action === 'qaqc' && r.result === 'ok') return false;
    const key = `${r.trace_id}|${r.object_key}|${r.action}|${r.target_system}`;
    return seen.has(key) ? false : (seen.add(key), true);
  }).slice(0, 150);
  const since = finals.at(-1)?.ts;
  const received = since
    ? await lineage.query({ customerId, actions: ['recepcion'], since: new Date(Date.parse(since) - 3_600_000).toISOString(), limit: 5_000 })
    : [];
  const start = new Map(received.map((r) => [r.trace_id, Date.parse(r.ts)]));
  return finals.map((r) => {
    const t0 = start.get(r.trace_id);
    return { ...r, latencyMs: DELIVERED.includes(r.result) && t0 !== undefined ? Date.parse(r.ts) - t0 : null };
  });
}

/** La URL de la traza lleva el hash de la clave, no la clave: puede ser un dato comercial. */
export const keyHash = (key: string): string => sha256Hex(key).slice(0, 16);

/** Recorrido de un registro: pasos comunes de la traza más los del propio registro, en orden. */
export async function getTrace(customerId: string, traceId: string, hash: string | null): Promise<LineageRow[]> {
  const rows = await services().lineage.query({ customerId, traceId, limit: 5_000 });
  return rows
    .filter((r) => !hash || (r.object_key !== null && keyHash(r.object_key) === hash) || r.object_key === null || r.component === 'ingress' || r.component === 'orchestrator' || (r.component === 'erp-connector' && r.action === 'lectura_erp' && /^\d+$/.test(r.object_key ?? '')))
    .reverse();
}

/** Una conexión de hoy: el Odoo de un cliente final hacia los productos que tiene contratados (plantilla de §6.4). */
export interface ConnectionRow {
  tenant: TenantRow;
  erp: ErpConnection | null;
}

/** Conexiones del cliente de la sesión, solo lectura. Sin URLs ni referencias a secretos: solo estados y fechas. */
export const listConnections = cache(async (customerId: string): Promise<ConnectionRow[]> => {
  const { db } = services();
  const tenants = await listTenants(customerId);
  const erps = await Promise.all(tenants.map((t) => db.erpConnection(t.id).get()));
  return tenants.map((tenant, i) => ({ tenant, erp: erps[i]?.data() ?? null }));
});

/** Sistemas configurados del cliente de la sesión (plan, PR 5). Nunca credenciales: solo su referencia y su caducidad. */
export const listSystems = cache(async (customerId: string): Promise<WithId<System>[]> => {
  const snap = await services().db.fs.collection('systems').where('owner.customer_id', '==', customerId).get();
  return snap.docs.map((d) => ({ id: d.id, ...systemSchema.parse(d.data()) })).sort((a, b) => a.name.localeCompare(b.name));
});

export async function getSystem(customerId: string, id: string): Promise<WithId<System> | null> {
  if (!systemIdSchema.safeParse(id).success) return null;
  const d = await services().db.fs.collection('systems').doc(id).get();
  const parsed = systemSchema.safeParse(d.data());
  return parsed.success && parsed.data.owner.customer_id === customerId ? { id: d.id, ...parsed.data } : null;
}

/** Conexiones configuradas del cliente (plan, PR 5 y 10), con el nombre de su origen. */
export const listConfiguredConnections = cache(async (customerId: string): Promise<(WithId<Connection> & { source: string })[]> => {
  const snap = await services().db.fs.collection('connections').where('customer_id', '==', customerId).get();
  const systems = new Map((await listSystems(customerId)).map((s) => [s.id, s.name]));
  return snap.docs
    .map((d) => ({ id: d.id, ...connectionSchema.parse(d.data()) }))
    .map((c) => ({ ...c, source: systems.get(c.source_system_id) ?? '—' }))
    .sort((a, b) => a.name.localeCompare(b.name));
});

export interface ConnectionDetail {
  connection: WithId<Connection>;
  versions: Version[];
  targets: Record<string, TargetState>;
}

/** Una conexión del cliente con sus versiones (la más reciente primero) y el estado de sus destinos. Otro cliente: `null`. */
export async function getConnection(customerId: string, id: string): Promise<ConnectionDetail | null> {
  if (!connectionIdSchema.safeParse(id).success) return null;
  const ref = services().db.fs.collection('connections').doc(id);
  const parsed = connectionSchema.safeParse((await ref.get()).data());
  if (!parsed.success || parsed.data.customer_id !== customerId) return null;
  const [versions, targets] = await Promise.all([ref.collection('versions').get(), ref.collection('targets').get()]);
  return {
    connection: { id, ...parsed.data },
    versions: versions.docs.map((d) => versionSchema.parse(d.data())).sort((a, b) => b.n - a.n),
    targets: Object.fromEntries(targets.docs.map((d) => [d.id, targetStateSchema.parse(d.data())])),
  };
}

/** Una fila del estado por destino: un destino de una conexión publicada o de la v1 de un cliente final. */
export interface DestinationRow {
  key: string;
  /** Conexión o cliente final, y adónde lleva su enlace. */
  owner: string;
  href: string;
  via: 'conexion' | 'v1';
  destination: string;
  target: string;
  tenantId: string | null;
  enabled: boolean;
}

/**
 * Destinos que entregan del cliente (plan, PR 9): los de cada conexión publicada y, para la v1, Avocat y Norte de
 * cada cliente final que los tiene activos. Sur, WM Suite y Manglai no entregan datos: son tareas manuales.
 */
export async function listDestinationRows(customerId: string): Promise<DestinationRow[]> {
  const [configured, systems, tenants] = await Promise.all([listConfiguredConnections(customerId), listSystems(customerId), listTenants(customerId)]);
  const names = new Map(systems.map((s) => [s.id, s.name]));
  const rows: DestinationRow[] = [];
  for (const c of configured.filter((x) => x.status === 'publicada')) {
    const detail = await getConnection(customerId, c.id);
    const spec = detail?.versions.find((v) => v.n === c.published_version)?.spec;
    for (const t of spec?.targets ?? []) {
      rows.push({
        key: `${c.id}|${t.target_id}`, owner: c.name, href: `/conexiones/${c.id}`, via: 'conexion',
        destination: names.get(t.system_id) ?? t.target_id, target: t.target_id, tenantId: c.tenant_id,
        enabled: detail?.targets[t.target_id]?.enabled ?? true,
      });
    }
  }
  for (const t of tenants) {
    for (const p of t.provisioning) {
      if (!(API_PRODUCTS as readonly string[]).includes(p.product) || p.state !== 'activo' || t.routing) continue;
      rows.push({
        key: `${t.id}|${p.product}`, owner: t.name, href: `/clientes/${t.id}`, via: 'v1',
        destination: PRODUCT_LABEL[p.product], target: p.product, tenantId: t.id, enabled: true,
      });
    }
  }
  return rows;
}

/**
 * Historial de configuración (`audit.config_changes`, plan PR 12): siempre del cliente de la sesión, que la consulta
 * filtra en BigQuery. Sin secretos: el orquestador solo guarda referencias y tapa lo sensible.
 */
export const configHistory = cache(async (customerId: string, q: { objectPrefix?: string; tenantId?: string; limit?: number } = {}) =>
  services().configAudit.query({ customerId, limit: 100, ...q }));
