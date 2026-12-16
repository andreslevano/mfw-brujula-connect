import {
  contractFields,
  DEFAULT_MAPPINGS,
  MAPPABLE_FIELDS,
  type FieldMapping,
  type MasterEntity,
} from '@brujula/canonical-model';
import { API_PRODUCTS, conflict, isApiProduct, notFound, type ApiProduct, type Db, type LineageStore, type Mapping, type MappingField } from '@brujula/shared';
import { AUTO_APPROVE, type FieldMapper } from './mapper.js';

const now = (): string => new Date().toISOString();
const root = (path: string): string => path.split('.')[0] as string;

export function defaultFields(entity: MasterEntity, product: ApiProduct): MappingField[] {
  const allowed = contractFields(product, entity) ?? [];
  return DEFAULT_MAPPINGS[entity]
    .filter((m) => allowed.includes(root(m.canonical)))
    .map((m) => ({ source: m.source, canonical: m.canonical, target: m.canonical, confidence: 100, status: 'aprobado', decided_by: 'sistema' }));
}

export class MappingService {
  constructor(
    private readonly db: Db,
    private readonly mapper: FieldMapper,
    private readonly lineage: LineageStore,
  ) {}

  async get(tenantId: string, entity: MasterEntity, product: ApiProduct): Promise<MappingField[]> {
    return (await this.db.mapping(tenantId, entity, product).get()).data()?.fields ?? defaultFields(entity, product);
  }

  /**
   * Campos para canonizar: los estándar, que hacen falta para validar aunque ningún contrato los pida, más los
   * aprobados en cualquier producto. Lo que recibe cada producto se recorta después.
   */
  static union(entity: MasterEntity, perProduct: MappingField[][]): FieldMapping[] {
    const approved = perProduct.flat().filter((f) => f.status === 'aprobado');
    const custom = approved.filter((f) => !DEFAULT_MAPPINGS[entity].some((d) => d.canonical === f.canonical));
    return [...DEFAULT_MAPPINGS[entity], ...custom.map(({ source, canonical }) => ({ source, canonical }))];
  }

  /** Crea el mapping por defecto que falte y añade propuestas para los campos `x_*` que aún no se han visto. */
  async ensure(customerId: string, tenantId: string, entity: MasterEntity, samples: Record<string, unknown>, contracted: readonly string[]): Promise<void> {
    for (const product of API_PRODUCTS) {
      const allowed = contractFields(product, entity);
      if (!contracted.includes(product) || !allowed) continue;
      const ref = this.db.mapping(tenantId, entity, product);
      const current = (await ref.get()).data();
      const fields = current?.fields ?? defaultFields(entity, product);
      const unseen = Object.entries(samples).filter(([name]) => !fields.some((f) => f.source === name));
      const taken = new Set(fields.filter((f) => f.status !== 'rechazado').map((f) => f.canonical));
      const candidates = MAPPABLE_FIELDS[entity].filter((c) => allowed.includes(root(c)) && !taken.has(c));
      const proposals = unseen.length && candidates.length
        ? await this.mapper.propose({ entity, fields: unseen.map(([name, masked_sample]) => ({ name, masked_sample })), candidates })
        : [];
      const best = new Map<string, (typeof proposals)[number]>();
      for (const p of proposals) {
        if (candidates.includes(p.canonical) && p.confidence > (best.get(p.canonical)?.confidence ?? -1)) best.set(p.canonical, p);
      }
      if (current && !best.size) continue;
      await ref.set({
        customer_id: customerId,
        tenant_id: tenantId,
        object: entity,
        product,
        version: (current?.version ?? 0) + 1,
        updated_at: now(),
        fields: [
          ...fields,
          ...[...best.values()].map((p): MappingField => ({
            source: p.source,
            canonical: p.canonical,
            target: p.canonical,
            confidence: p.confidence,
            status: p.confidence >= AUTO_APPROVE ? 'aprobado' : 'propuesto',
            decided_by: p.confidence >= AUTO_APPROVE ? 'sistema' : null,
          })),
        ],
      });
    }
  }

  async decide(id: string, source: string, decision: 'aprobado' | 'rechazado', actor: string, traceId: string): Promise<void> {
    const ref = this.db.mappings.doc(id);
    const mapping = await this.db.fs.runTransaction(async (tx): Promise<Mapping> => {
      const m = (await tx.get(ref)).data();
      const field = m?.fields.find((f) => f.source === source);
      if (!m || !field) throw notFound('El mapping');
      if (field.status !== 'propuesto') throw conflict('Este campo ya está decidido');
      tx.update(ref, {
        version: m.version + 1,
        updated_at: now(),
        fields: m.fields.map((f) => (f.source === source ? { ...f, status: decision, decided_by: actor } : f)),
      });
      return m;
    });
    await this.lineage.record([
      {
        component: 'pipeline', action: 'mapping_decidido', result: decision, trace_id: traceId, tenant_id: mapping.tenant_id,
        object: mapping.object, source_field: source, target_system: mapping.product,
        target_field: mapping.fields.find((f) => f.source === source)?.canonical ?? null, actor,
      },
    ]);
  }

  static isDeliverable(product: string): product is ApiProduct {
    return isApiProduct(product as ApiProduct);
  }
}
