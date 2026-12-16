import {
  bomDependencies,
  canonicalize,
  checkRecord,
  checkTenant,
  dataPayloadSchema,
  entityFields,
  filterByContract,
  getPath,
  isMaster,
  isStale,
  isSubscribed,
  RETURN_CONTRACTS,
  RULES,
  setPath,
  WRITEBACK_FIELDS,
  writebackPayloadSchema,
  type Entity,
  type Finding,
  type MasterEntity,
  type SourceRecord,
} from '@brujula/canonical-model';
import { MAX_BATCH, type DeliveryAdapter, type DeliveryRecord } from '@brujula/connectors';
import {
  API_PRODUCTS,
  buildEnvelope,
  conflict,
  opaqueId,
  envelopeSchema,
  errorMessage,
  hashObject,
  invalid,
  lineageOf,
  newUuid,
  notFound,
  productSchema,
  tenantIdSchema,
  type ApiProduct,
  type Db,
  type Envelope,
  type EventBus,
  type LineageInput,
  type LineageStore,
  type Logger,
  type MappingField,
  type Parked,
  type PayloadStore,
  type Product,
  type RecordState,
  type Tenant,
} from '@brujula/shared';
import { z } from 'zod';
import { MappingService } from './mappings.js';
import { suggestCorrection } from './suggestions.js';

export const PARK_RETRY_MS = 5 * 60_000;
export const PARK_WINDOW_MS = 24 * 3_600_000;
const iso = (ms = Date.now()): string => new Date(ms).toISOString();
const META = ['tenant_id', 'version', 'source_ref'];

export interface PipelineDeps {
  db: Db;
  bus: EventBus;
  payloads: PayloadStore;
  lineage: LineageStore;
  delivery: DeliveryAdapter;
  mappings: MappingService;
  logger: Logger;
  parkRetryMs?: number;
}

type EventMeta = Omit<Envelope, 'payload' | 'payload_ref'>;
/** Lo que se guarda en Storage para poder reprocesar un registro en cuarentena o aparcado. */
const storedSchema = z.object({
  event: z.record(z.string(), z.unknown()),
  record: dataPayloadSchema.shape.records.element.nullable(),
  patch: z.object({ field: z.string(), value: z.unknown() }).nullable().default(null),
});
type Stored = z.infer<typeof storedSchema>;

export type Outcome = 'entregado' | 'cuarentena' | 'aparcado' | 'descartado' | 'sin_destino';

interface Item {
  src: SourceRecord;
  record: Record<string, unknown>;
  sha: string;
  outcome: Outcome;
  state: RecordState | null;
  cause: string | null;
}

interface ProcessOptions {
  /** Reproceso pedido por una persona: se salta Q08 salvo que ya haya una versión posterior. */
  force?: boolean;
  patch?: Stored['patch'];
  /** Reintento de un aparcado: solo interesa este producto. */
  only?: ApiProduct;
  actor?: string;
  /** Distingue un reproceso del envío original: con la misma clave, el producto repetiría su respuesta anterior. */
  attemptId?: string;
}

const metaOf = (e: Envelope): EventMeta => {
  const { payload: _p, payload_ref: _r, ...rest } = e;
  return rest;
};

export class Pipeline {
  constructor(private readonly d: PipelineDeps) {}

  // ─── Maestros (flujo B) ────────────────────────────────────────────────────────────────────────

  async handleData(event: Envelope, payload: unknown): Promise<void> {
    if (!isMaster(event.object)) throw invalid('Objeto no admitido');
    const data = dataPayloadSchema.parse(payload);
    const mismatch = checkTenant(event.tenant_id, data.credential_tenant_id);
    if (mismatch) return this.rejectForeignTenant(event, data.credential_tenant_id, mismatch, data.records);

    const items = await this.process(metaOf(event), event.object, data.records);
    if (data.load) {
      const count = (...o: Outcome[]): number => items.filter((i) => o.includes(i.outcome)).length;
      const causes: Record<string, number> = {};
      for (const i of items) if (i.outcome === 'cuarentena' && i.cause) causes[i.cause] = (causes[i.cause] ?? 0) + 1;
      await this.d.db.loadBatches(event.tenant_id, data.load.run_id).doc(data.load.batch_id).set(
        {
          processed: true,
          valid: count('entregado', 'sin_destino'),
          quarantined: count('cuarentena'),
          parked: count('aparcado'),
          discarded: count('descartado'),
          causes,
        } as never,
        { merge: true },
      );
    }
  }

  /** Q01: nada se entrega. El dato queda en la cuarentena de su dueño, nunca en la del tenant declarado. */
  private async rejectForeignTenant(event: Envelope, owner: string, finding: Finding, records: SourceRecord[]): Promise<void> {
    this.d.logger.error({ alert: 'security_event', trace_id: event.trace_id, event_id: event.event_id }, 'tenant del evento distinto al de la credencial');
    await this.d.lineage.record([
      { component: 'pipeline', action: 'evento_seguridad', result: 'tenant_mismatch', ...lineageOf(event), target_field: 'tenant_id' },
    ]);
    if (!tenantIdSchema.safeParse(owner).success || !(await this.d.db.tenant(owner).get()).exists) return;
    for (const r of records) await this.quarantine(owner, metaOf(event), event.object, r.key, finding, r, null, {});
  }

  private async destinations(tenantId: string, tenant: Tenant, entity: Entity): Promise<{ active: ApiProduct[]; waiting: ApiProduct[] }> {
    const subscribed = API_PRODUCTS.filter((p) => tenant.contracted.includes(p) && isSubscribed(p, entity));
    const states = new Map((await this.d.db.provisioning(tenantId).get()).docs.map((x) => [x.id, x.data().state]));
    return { active: subscribed.filter((p) => states.get(p) === 'activo'), waiting: subscribed.filter((p) => states.get(p) !== 'activo') };
  }

  private async process(event: EventMeta, entity: MasterEntity, records: SourceRecord[], opts: ProcessOptions = {}): Promise<Item[]> {
    const tenantId = event.tenant_id;
    const rows: LineageInput[] = [];
    const row = (key: string, r: Omit<LineageInput, 'component' | 'trace_id'>): void => {
      rows.push({
        component: 'pipeline', trace_id: event.trace_id, event_id: event.event_id, tenant_id: tenantId, object: entity,
        object_key: key, actor: opts.actor ?? 'sistema', ...r,
      });
    };
    try {
      const tenant = await this.d.db.activeTenant(tenantId);
      if (!tenant) {
        records.forEach((r) => row(r.key, { action: 'qaqc', result: 'cliente_no_activo' }));
        return records.map((src) => ({ src, record: {}, sha: '', outcome: 'descartado', state: null, cause: null }));
      }
      const { active, waiting } = await this.destinations(tenantId, tenant, entity);
      const products = opts.only ? active.filter((p) => p === opts.only) : active;
      const perProduct = new Map<ApiProduct, MappingField[]>();
      for (const p of active) perProduct.set(p, await this.d.mappings.get(tenantId, entity, p));
      const mapping = MappingService.union(entity, [...perProduct.values()]);

      const items = records.map((src): Item => {
        const record = canonicalize(src.raw, mapping, {
          tenant_id: tenantId, version: src.version, source_ref: `${entity}:${src.source_id}`,
        });
        if (opts.patch) setPath(record, opts.patch.field, opts.patch.value);
        const sha = hashObject(Object.fromEntries(Object.entries(record).filter(([k]) => !META.includes(k))));
        return { src, record, sha, outcome: 'entregado', state: null, cause: null };
      });

      // QAQC del registro: Q02–Q06 y Q09
      const blocking = new Map<Item, Finding>();
      const partial = new Map<Item, Finding[]>();
      for (const item of items) {
        const findings = checkRecord(entity, item.record, tenant.contracted);
        const block = findings.find((f) => f.product === null);
        if (block) blocking.set(item, block);
        partial.set(item, findings.filter((f) => f.product !== null));
      }

      // Q08 y registro de la versión, en una transacción: un lote y un delta pueden llegar a la vez.
      const failed = (i: Item): boolean => blocking.has(i) || (partial.get(i) ?? []).length > 0;
      const wasQuarantined = await this.accept(event, entity, items, failed, products, opts.force ?? false);

      for (const item of items) {
        const key = item.src.key;
        const block = blocking.get(item);
        if (item.outcome === 'descartado') {
          row(key, { action: 'qaqc', result: 'descartado', target_field: 'Q08', payload_sha256: item.sha });
        } else if (block) {
          item.outcome = 'cuarentena';
          item.cause = RULES[block.rule].cause;
          await this.quarantine(tenantId, event, entity, key, block, item.src, item.record, {});
          row(key, { action: 'qaqc', result: 'cuarentena', source_field: block.field, target_field: block.rule, payload_sha256: item.sha });
        } else {
          row(key, { action: 'qaqc', result: 'ok', payload_sha256: item.sha });
          if (wasQuarantined.has(item)) await this.resolveQuarantine(tenantId, entity, key, opts.actor ?? 'sistema');
          for (const f of partial.get(item) ?? []) {
            await this.quarantine(tenantId, event, entity, key, f, item.src, item.record, { product: f.product as Product });
            row(key, { action: 'qaqc', result: 'cuarentena', source_field: f.field, target_field: f.rule, target_system: f.product });
          }
        }
      }

      const live = items.filter((i) => i.outcome === 'entregado');
      for (const p of waiting) live.forEach((i) => row(i.src.key, { action: 'enrutado', result: 'producto_no_activo', target_system: p }));
      if (!products.length) {
        live.forEach((i) => {
          i.outcome = 'sin_destino';
          if (!waiting.length) row(i.src.key, { action: 'enrutado', result: 'sin_destino' });
        });
        return items;
      }

      // Un producto caído no frena a los demás; al final se relanza el error y Pub/Sub repite solo lo que falta.
      const errors: unknown[] = [];
      for (const product of products) {
        try {
          await this.deliverTo(product, event, entity, live, perProduct.get(product) ?? [], row, opts.attemptId);
        } catch (err) {
          errors.push(err);
          live.forEach((i) => row(i.src.key, {
            action: 'entrega', result: 'error', target_system: product, http_status: (err as { httpStatus?: number | null }).httpStatus ?? null,
          }));
          this.d.logger.warn({ err, tenant_id: tenantId, product, trace_id: event.trace_id }, 'entrega fallida');
        }
      }
      if (errors.length) throw errors[0];
      return items;
    } finally {
      await this.d.lineage.record(rows);
    }
  }

  /** Marca `descartado` lo que Q08 rechaza y guarda la versión del resto. Devuelve los que estaban en cuarentena. */
  private async accept(
    event: EventMeta, entity: string, items: Item[], failed: (item: Item) => boolean, products: ApiProduct[], force: boolean,
  ): Promise<Set<Item>> {
    const { db } = this.d;
    const refs = items.map((i) => db.recordState(event.tenant_id, entity, i.src.key));
    return db.fs.runTransaction(async (tx) => {
      const snaps = await tx.getAll(...refs);
      const was = new Set<Item>();
      items.forEach((item, i) => {
        const ref = refs[i];
        const last = (snaps[i]?.data() as RecordState | undefined) ?? null;
        item.outcome = 'entregado';
        item.state = last;
        if (last) {
          const older = item.src.version < last.version;
          const same = isStale({ version: item.src.version, sha: item.sha }, { version: last.version, sha: last.content_sha });
          // Contenido repetido, pero queda algún producto sin recibirlo (producto recién activado).
          const pending = last.quarantined || products.some((p) => !last.delivered[p]);
          const resumed = last.event_id === event.event_id;
          if (older || (same && !force && !resumed && !pending)) {
            item.outcome = 'descartado';
            return;
          }
          if (last.quarantined) was.add(item);
        }
        if (!ref) return;
        const next: RecordState = {
          customer_id: event.customer_id,
          tenant_id: event.tenant_id,
          object: entity,
          object_key: item.src.key,
          version: item.src.version,
          event_id: event.event_id,
          content_sha: item.sha,
          source_id: item.src.source_id,
          quarantined: failed(item),
          delivered: last?.delivered ?? {},
          updated_at: iso(),
        };
        item.state = next;
        tx.set(ref, next);
      });
      return was;
    });
  }

  private project(product: ApiProduct, entity: Entity, record: Record<string, unknown>, mapping: MappingField[]): Record<string, unknown> {
    // Solo campos con mapping aprobado para este producto y, encima, solo los del contrato.
    const approved: Record<string, unknown> = {};
    for (const f of mapping) {
      if (f.status !== 'aprobado') continue;
      const value = getPath(record, f.canonical);
      if (value !== undefined) setPath(approved, f.canonical, value);
    }
    const allowed = filterByContract(product, entity, approved) ?? {};
    const out: Record<string, unknown> = {};
    for (const f of mapping) {
      if (f.status !== 'aprobado') continue;
      const value = getPath(allowed, f.canonical);
      if (value !== undefined) setPath(out, f.target, value);
    }
    return out;
  }

  private async deliverTo(
    product: ApiProduct, event: EventMeta, entity: MasterEntity, items: Item[], mapping: MappingField[],
    row: (key: string, r: Omit<LineageInput, 'component' | 'trace_id'>) => void,
    attemptId?: string,
  ): Promise<void> {
    const ready: { item: Item; record: DeliveryRecord; sha: string }[] = [];
    const total = entityFields(entity).length;
    const missing = entity === 'bom' ? await this.missingMaterials(event.tenant_id, product, items) : new Map<Item, string>();
    for (const item of items) {
      const key = item.src.key;
      const waits = missing.get(item);
      if (waits !== undefined) {
        item.outcome = 'aparcado';
        await this.park(event, entity, item, product, waits);
        row(key, { action: 'qaqc', result: 'aparcado', target_system: product, target_field: 'Q07', source_field: waits });
        continue;
      }
      const data = this.project(product, entity, item.record, mapping);
      const sha = hashObject(data);
      row(key, { action: 'enrutado', result: 'ok', target_system: product, target_field: `${Object.keys(data).length} de ${total} campos` });
      if (item.state?.delivered[product]?.sha === sha) {
        row(key, { action: 'entrega', result: 'sin_cambios', target_system: product, payload_sha256: sha });
        continue;
      }
      ready.push({ item, record: { key, version: item.src.version, data }, sha });
    }

    for (let i = 0; i < ready.length; i += MAX_BATCH) {
      const chunk = ready.slice(i, i + MAX_BATCH);
      let results = await this.send(product, event, entity, chunk.map((c) => c.record), attemptId);
      if (chunk.length > 1 && results.every((r) => r.status === 'rejected' && r.http_status >= 400)) {
        // El producto rechazó el lote completo: se reenvía de uno en uno para aislar el registro malo.
        results = [];
        for (const c of chunk) results.push(...(await this.send(product, event, entity, [c.record], attemptId)));
      }
      const done: { item: Item; sha: string }[] = [];
      for (const [j, c] of chunk.entries()) {
        const r = results[j];
        const ok = r !== undefined && r.status !== 'rejected';
        row(c.record.key, {
          action: 'entrega', result: !ok ? 'rechazado' : r.status === 'duplicate' ? 'duplicado' : 'entregado',
          target_system: product, http_status: r?.http_status ?? null, payload_sha256: c.sha,
        });
        if (ok) {
          done.push(c);
          continue;
        }
        c.item.outcome = 'cuarentena';
        c.item.cause = RULES.ENTREGA.cause;
        await this.quarantine(
          event.tenant_id, event, entity, c.record.key,
          { rule: 'ENTREGA', message: `${product} rechazó el registro: ${r?.error ?? 'sin detalle'}`, field: null, product: null },
          c.item.src, null, { product },
        );
        await this.d.db.recordState(event.tenant_id, entity, c.record.key).update({ quarantined: true });
      }
      await this.markDelivered(event.tenant_id, entity, product, done);
    }
  }

  private send(product: ApiProduct, event: EventMeta, entity: string, records: DeliveryRecord[], attemptId = '') {
    const idempotencyKey = hashObject([attemptId, event.tenant_id, product, entity, records.map((r) => [r.key, r.version, hashObject(r.data)])]);
    return this.d.delivery.deliver(product, event.tenant_id, entity, records, idempotencyKey);
  }

  private async markDelivered(tenantId: string, entity: string, product: ApiProduct, done: { item: Item; sha: string }[]): Promise<void> {
    if (!done.length) return;
    const { db } = this.d;
    const refs = done.map((x) => db.recordState(tenantId, entity, x.item.src.key));
    await db.fs.runTransaction(async (tx) => {
      const snaps = await tx.getAll(...refs);
      done.forEach((x, i) => {
        const cur = snaps[i]?.data() as RecordState | undefined;
        const ref = refs[i];
        // Si entretanto entró una versión posterior, la entrega que cuenta es la suya.
        if (!cur || !ref || cur.version !== x.item.src.version) return;
        tx.set(ref, { ...cur, delivered: { ...cur.delivered, [product]: { version: cur.version, sha: x.sha } } });
      });
    });
  }

  // ─── Aparcado por dependencia (Q07) ────────────────────────────────────────────────────────────

  /** Primer componente de cada BOM que aún no existe como material en el producto destino. */
  private async missingMaterials(tenantId: string, product: ApiProduct, items: Item[]): Promise<Map<Item, string>> {
    const { db } = this.d;
    const keys = [...new Set(items.flatMap((i) => bomDependencies(i.record)))];
    const present = new Map<string, boolean>();
    for (let i = 0; i < keys.length; i += 300) {
      const slice = keys.slice(i, i + 300);
      const snaps = await db.fs.getAll(...slice.map((k) => db.recordState(tenantId, 'material', k)));
      slice.forEach((k, j) => {
        const s = snaps[j]?.data() as RecordState | undefined;
        present.set(k, Boolean(s?.delivered[product]));
      });
    }
    const out = new Map<Item, string>();
    for (const item of items) {
      for (const key of bomDependencies(item.record)) {
        if (!present.get(key)) present.set(key, await this.d.delivery.exists(product, tenantId, 'material', key));
        if (!present.get(key)) {
          out.set(item, key);
          break;
        }
      }
    }
    return out;
  }

  private async park(event: EventMeta, entity: string, item: Item, product: ApiProduct, waitsKey: string): Promise<void> {
    const ref = this.d.db.parked.doc(opaqueId(event.tenant_id, entity, item.src.key, product));
    const cur = (await ref.get()).data();
    const same = cur && cur.event.event_id === event.event_id;
    const stored: Stored = { event, record: item.src, patch: null };
    await ref.set({
      customer_id: event.customer_id,
      tenant_id: event.tenant_id,
      object: entity,
      document_key: item.src.key,
      product,
      waits_for: { object: 'material', key: waitsKey, product },
      payload_ref: same ? cur.payload_ref : await this.d.payloads.put(event.tenant_id, `${event.event_id}-ap-${hashObject([item.src.key, product]).slice(0, 12)}`, stored),
      event,
      attempts: same ? cur.attempts : 0,
      status: 'esperando',
      created_at: same ? cur.created_at : iso(),
      next_retry_at: iso(Date.now() + (this.d.parkRetryMs ?? PARK_RETRY_MS)),
      expires_at: same ? cur.expires_at : iso(Date.now() + PARK_WINDOW_MS),
    });
  }

  /** Job cada 5 min: reintenta los aparcados vencidos y alerta de los que superan 24 h. */
  async retryParked(now = Date.now()): Promise<{ retried: number; delivered: number; expired: number }> {
    const due = await this.d.db.parked.where('status', '==', 'esperando').where('next_retry_at', '<=', iso(now)).limit(500).get();
    const out = { retried: 0, delivered: 0, expired: 0 };
    for (const doc of due.docs) {
      out.retried++;
      try {
        const result = await this.retryOneParked(doc.id, 'sistema', now);
        if (result === 'aparcado_caducado') out.expired++;
        else if (result !== 'aparcado') out.delivered++;
      } catch (err) {
        this.d.logger.warn({ reason: errorMessage(err), parked_id: doc.id }, 'reintento de aparcado fallido');
      }
    }
    return out;
  }

  async retryOneParked(id: string, actor: string, now = Date.now()): Promise<Outcome | 'aparcado_caducado'> {
    const ref = this.d.db.parked.doc(id);
    const parked: Parked | undefined = (await ref.get()).data();
    if (!parked) throw notFound('El documento aparcado');
    const stored = storedSchema.parse(await this.d.payloads.get(parked.payload_ref));
    const event = envelopeMeta(stored.event);
    if (!stored.record || !isMaster(parked.object)) throw invalid('Documento aparcado no válido');
    await ref.update({ attempts: parked.attempts + 1, next_retry_at: iso(now + (this.d.parkRetryMs ?? PARK_RETRY_MS)) });
    const [item] = await this.process(event, parked.object, [stored.record], { only: parked.product as ApiProduct, actor, force: true });
    const outcome = item?.outcome ?? 'descartado';
    if (outcome !== 'aparcado') {
      await ref.delete();
      return outcome;
    }
    if (now >= Date.parse(parked.expires_at)) {
      await ref.update({ status: 'caducado' });
      this.d.logger.error({ alert: 'parked_expired', tenant_id: parked.tenant_id, object: parked.object }, 'documento aparcado más de 24 h');
      return 'aparcado_caducado';
    }
    return 'aparcado';
  }

  // ─── Cuarentena ────────────────────────────────────────────────────────────────────────────────

  private async quarantine(
    tenantId: string, event: EventMeta, entity: string, key: string, f: Finding, src: SourceRecord | null,
    record: Record<string, unknown> | null, opts: { product?: Product },
  ): Promise<void> {
    const ref = this.d.db.quarantine.doc(opaqueId(tenantId, entity, key, f.rule, opts.product ?? 'todos'));
    const cur = (await ref.get()).data();
    const stored: Stored = { event, record: src, patch: null };
    const payload_ref = await this.d.payloads.put(tenantId, `${event.event_id}-q-${hashObject([key, f.rule, opts.product]).slice(0, 12)}`, stored);
    await ref.set({
      // La pareja ya se comprobó al entrar el evento: es el cliente de la credencial con la que llegó.
      customer_id: event.customer_id,
      tenant_id: tenantId,
      object: entity,
      object_key: key,
      product: opts.product ?? null,
      rule_id: f.rule,
      message: f.message,
      payload_ref,
      event,
      ai_suggestion: record ? suggestCorrection(f, record) : null,
      cause_group: RULES[f.rule].cause,
      status: 'abierta',
      created_at: cur?.status === 'abierta' ? cur.created_at : iso(),
      updated_at: iso(),
      resolved_by: null,
    });
  }

  private async resolveQuarantine(tenantId: string, entity: string, key: string, actor: string): Promise<void> {
    const open = await this.d.db.quarantine
      .where('tenant_id', '==', tenantId).where('object', '==', entity).where('object_key', '==', key).where('status', '==', 'abierta').get();
    await Promise.all(open.docs.map((q) => q.ref.update({ status: 'resuelta', resolved_by: actor, updated_at: iso() })));
  }

  /** Reprocesa un registro, aplicando o no la corrección propuesta. Siempre lo pide una persona. */
  async reprocess(id: string, actor: string, applySuggestion: boolean): Promise<Outcome> {
    const ref = this.d.db.quarantine.doc(id);
    const q = (await ref.get()).data();
    if (!q) throw notFound('El registro en cuarentena');
    if (q.status !== 'abierta') throw conflict('El registro ya no está en cuarentena');
    if (q.rule_id === 'Q01') throw conflict('Un evento con tenant ajeno no se puede reprocesar: solo descartar');
    if (!isMaster(q.object)) throw conflict('Este registro se corrige en su origen: el siguiente aviso lo reprocesa');
    const patch = applySuggestion ? (q.ai_suggestion?.patch ?? null) : null;
    if (applySuggestion && !patch) throw conflict('No hay ninguna corrección segura que aplicar');
    const stored = storedSchema.parse(await this.d.payloads.get(q.payload_ref));
    if (!stored.record) throw invalid('El registro no tiene contenido que reprocesar');
    const event = envelopeMeta(stored.event);
    if (event.tenant_id !== q.tenant_id) throw conflict('El tenant del registro no coincide');

    const [item] = await this.process(event, q.object, [stored.record], { force: true, patch, actor, attemptId: newUuid() });
    const outcome = item?.outcome ?? 'descartado';
    await this.d.lineage.record([
      {
        component: 'pipeline', action: patch ? 'correccion_aplicada' : 'reproceso', result: outcome, trace_id: event.trace_id,
        event_id: event.event_id, tenant_id: q.tenant_id, object: q.object, object_key: q.object_key, source_field: patch?.field ?? null, actor,
      },
    ]);
    // Q03 y ENTREGA afectan a un producto: si vuelven a fallar, `quarantine` ha reabierto el documento después.
    const after = (await ref.get()).data();
    if (outcome !== 'cuarentena' && after?.status === 'abierta' && after.updated_at === q.updated_at) {
      await ref.update({ status: 'resuelta', resolved_by: actor, updated_at: iso() });
    }
    return outcome;
  }

  async discard(id: string, actor: string, traceId: string): Promise<void> {
    const ref = this.d.db.quarantine.doc(id);
    const q = (await ref.get()).data();
    if (!q) throw notFound('El registro en cuarentena');
    if (q.status !== 'abierta') throw conflict('El registro ya no está en cuarentena');
    await ref.update({ status: 'descartada', resolved_by: actor, updated_at: iso() });
    await this.d.lineage.record([
      { component: 'pipeline', action: 'cuarentena_descartada', result: 'ok', trace_id: traceId, tenant_id: q.tenant_id, object: q.object, object_key: q.object_key, actor },
    ]);
  }

  // ─── Resultados de producto (flujo C) ──────────────────────────────────────────────────────────

  async handleResult(event: Envelope, payload: unknown): Promise<void> {
    const product = productSchema.parse(event.origin.replace(/^product:/, ''));
    const base = { component: 'pipeline' as const, ...lineageOf(event) };
    const tenant = await this.d.db.activeTenant(event.tenant_id);
    const state = tenant ? (await this.d.db.provisioning(event.tenant_id).doc(product).get()).data()?.state : undefined;
    if (!tenant || state !== 'activo') {
      // La credencial del producto es válida, pero no para este cliente (regla 4).
      this.d.logger.error({ alert: 'security_event', trace_id: event.trace_id, product }, 'resultado de un producto sin acceso al cliente');
      if (tenant) {
        await this.quarantine(
          event.tenant_id, metaOf(event), event.object, event.object_key,
          { rule: 'Q01', message: `${product} envió un resultado sin tener acceso a este cliente`, field: 'tenant_id', product: null }, null, null, {},
        );
      }
      await this.d.lineage.record([{ ...base, action: 'evento_seguridad', result: 'tenant_mismatch', target_system: product }]);
      return;
    }
    if (event.object !== 'huella' || !RETURN_CONTRACTS[product]?.includes('huella')) throw invalid('Resultado no admitido por el contrato');

    const record = {
      ...(payload as Record<string, unknown>),
      tenant_id: event.tenant_id, version: event.version, source_ref: `${product}:${event.object_key}`, material: event.object_key,
    };
    const finding = checkRecord('huella', record, tenant.contracted)[0];
    if (finding) {
      await this.quarantine(event.tenant_id, metaOf(event), 'huella', event.object_key, finding, null, null, {});
      await this.d.lineage.record([{ ...base, action: 'qaqc', result: 'cuarentena', source_field: finding.field, target_field: finding.rule }]);
      return;
    }

    const { db } = this.d;
    const ref = db.recordState(event.tenant_id, 'huella', event.object_key);
    const sha = hashObject(payload);
    const fresh = await db.fs.runTransaction(async (tx) => {
      const last = (await tx.get(ref)).data();
      if (last && last.event_id !== event.event_id && isStale({ version: event.version, sha }, { version: last.version, sha: last.content_sha })) return false;
      tx.set(ref, {
        customer_id: event.customer_id, tenant_id: event.tenant_id, object: 'huella', object_key: event.object_key, version: event.version, event_id: event.event_id,
        content_sha: sha, source_id: null, quarantined: false, delivered: {}, updated_at: iso(),
      });
      return true;
    });
    if (!fresh) return this.d.lineage.record([{ ...base, action: 'qaqc', result: 'descartado', target_field: 'Q08' }]);
    await this.resolveQuarantine(event.tenant_id, 'huella', event.object_key, 'sistema');

    const target = WRITEBACK_FIELDS.huella;
    const vals: Record<string, unknown> = {};
    for (const [canonical, field] of Object.entries(target.fields)) {
      const value = (record as Record<string, unknown>)[canonical];
      if (value === null || value === undefined) continue;
      vals[field] = canonical === 'calculado_en' ? iso(Date.parse(String(value))).slice(0, 19).replace('T', ' ') : value;
    }
    const material = (await db.recordState(event.tenant_id, target.entity, event.object_key).get()).data();
    await this.d.bus.publish(
      'data.writeback',
      buildEnvelope({
        event_type: 'data.writeback.requested', customer_id: event.customer_id, tenant_id: event.tenant_id, object: 'huella', object_key: event.object_key,
        version: event.version, origin: event.origin, occurred_at: event.occurred_at, received_at: event.received_at, trace_id: event.trace_id,
        payload: writebackPayloadSchema.parse({
          credential_tenant_id: event.tenant_id, model: target.model, key: event.object_key, source_id: material?.source_id ?? null, vals,
        }),
      }),
    );
    await this.d.lineage.record([
      { ...base, action: 'qaqc', result: 'ok', payload_sha256: sha },
      { ...base, action: 'enrutado', result: 'ok', target_system: 'erp', target_field: `${Object.keys(vals).length} campos x_brujula_*` },
    ]);
  }
}

/** Reconstruye y valida el sobre guardado junto a un registro en cuarentena o aparcado. */
function envelopeMeta(raw: unknown): EventMeta {
  return metaOf(envelopeSchema.parse({ ...(raw as object), payload: {} }));
}
