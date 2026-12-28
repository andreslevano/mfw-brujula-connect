import type { Db } from './db.js';
import { customerIdSchema, MFW_CUSTOMER_ID, tenantIdSchema } from './domain.js';
import type { DeliveryStats, DestinationStats, LineageInput, LineageQuery, LineageRow, LineageStore } from './lineage.js';

/**
 * Registro cliente final → cliente (ADR 0026). El cliente de un cliente final no cambia nunca, así que lo que se
 * encuentra se guarda en memoria sin caducidad; lo que no se encuentra, solo unos segundos (puede estar dándose de alta).
 */
export class CustomerRegistry {
  private readonly known = new Map<string, string>();
  private readonly missing = new Map<string, number>();

  constructor(
    private readonly db: Db,
    private readonly missTtlMs = 10_000,
  ) {}

  /** `null` si el cliente final no existe. */
  async customerOf(tenantId: string): Promise<string | null> {
    if (!tenantIdSchema.safeParse(tenantId).success) return null;
    const hit = this.known.get(tenantId);
    if (hit) return hit;
    const miss = this.missing.get(tenantId);
    if (miss && miss > Date.now()) return null;
    const t = (await this.db.tenant(tenantId).get()).data();
    if (!t) {
      if (this.missing.size > 10_000) this.missing.clear();
      this.missing.set(tenantId, Date.now() + this.missTtlMs);
      return null;
    }
    this.known.set(tenantId, t.customer_id);
    return t.customer_id;
  }

  /**
   * Comprueba la pareja de un evento contra el registro, en cada salto.
   * - `ok`: el cliente final existe y es de ese cliente.
   * - `nuevo`: el cliente final aún no existe; solo vale donde se crean (el alta, en `control.cliente`).
   * - `ajeno`: existe y es de otro cliente, o el `customer_id` no es válido. Evento de seguridad.
   */
  async check(event: { customer_id: string; tenant_id: string }): Promise<'ok' | 'nuevo' | 'ajeno'> {
    if (!customerIdSchema.safeParse(event.customer_id).success) return 'ajeno';
    const owner = await this.customerOf(event.tenant_id);
    if (owner === null) return 'nuevo';
    return owner === event.customer_id ? 'ok' : 'ajeno';
  }
}

/**
 * Lineage con `customer_id`: si la fila no lo trae, se deduce del cliente final. Así no hay que tocar cada llamada,
 * y una fila nunca lleva un cliente distinto del de su cliente final.
 */
export function withCustomers(store: LineageStore, registry: CustomerRegistry): LineageStore {
  return new CustomerLineage(store, registry);
}

class CustomerLineage implements LineageStore {
  constructor(
    private readonly inner: LineageStore,
    private readonly registry: CustomerRegistry,
  ) {}
  async record(rows: LineageInput[]): Promise<void> {
    const filled = await Promise.all(
      rows.map(async (r) => {
        if (!r.tenant_id) return r;
        const owner = await this.registry.customerOf(r.tenant_id);
        if (owner && r.customer_id && r.customer_id !== owner) {
          throw new Error(`lineage: la fila dice ${r.customer_id} y el cliente final es de ${owner}`);
        }
        return { ...r, customer_id: owner ?? r.customer_id ?? null };
      }),
    );
    await this.inner.record(filled);
  }
  query(q: LineageQuery): Promise<LineageRow[]> {
    return this.inner.query(q);
  }
  stats(since: string, customerId?: string): Promise<DeliveryStats> {
    return this.inner.stats(since, customerId);
  }
  destinations(since: string, customerId: string): Promise<DestinationStats[]> {
    return this.inner.destinations(since, customerId);
  }
}

/** Colecciones con `customer_id` (sección 8.1). */
export const CUSTOMER_SCOPED = ['tenants', 'quarantine', 'parked', 'mappings', 'tasks', 'record_state', 'writeback_state'] as const;

/**
 * Migración a la v1.4, idempotente: crea el cliente MobilityForWork y pone su `customer_id` a todo lo que no lo
 * tiene. Lo que ya tiene cliente no se toca. Ejecutarla dos veces no cambia nada.
 */
export async function migrateToCustomers(db: Db, now = new Date()): Promise<{ created: boolean; backfilled: Record<string, number> }> {
  const ref = db.customer(MFW_CUSTOMER_ID);
  const created = await db.fs.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) return false;
    const ts = now.toISOString();
    tx.create(ref, { name: 'MobilityForWork', slug: 'mobilityforwork', status: 'activo', idp_tenant_id: null, provisioning: true, invite_scope: 'cualquiera', auto_join: false, created_at: ts, updated_at: ts });
    return true;
  });
  const backfilled: Record<string, number> = {};
  for (const name of CUSTOMER_SCOPED) {
    let n = 0;
    let last: string | undefined;
    for (;;) {
      let q = db.fs.collection(name).orderBy('__name__').limit(400);
      if (last) q = q.startAfter(last);
      const page = await q.get();
      if (page.empty) break;
      const batch = db.fs.batch();
      let pending = 0;
      for (const d of page.docs) {
        if (d.get('customer_id') === undefined) {
          batch.update(d.ref, { customer_id: MFW_CUSTOMER_ID });
          pending++;
        }
      }
      if (pending) await batch.commit();
      n += pending;
      last = page.docs[page.docs.length - 1]?.id;
      if (page.size < 400) break;
    }
    backfilled[name] = n;
  }
  return { created, backfilled };
}
