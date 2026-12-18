import { ODOO_SOURCES, versionFromWriteDate, type MasterEntity, type SourceRecord } from '@brujula/canonical-model';
import type { OdooClient, OdooRecord } from '@brujula/connectors';

const many2oneId = (v: unknown): number | null =>
  Array.isArray(v) && typeof v[0] === 'number' ? v[0] : typeof v === 'number' ? v : null;
const many2oneName = (v: unknown): string | null => (Array.isArray(v) && typeof v[1] === 'string' ? v[1] : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const writeDate = (r: OdooRecord): string => String(r.write_date);

/** Clave natural; sin ella el registro se identifica por su id de Odoo y QAQC lo manda a cuarentena (Q09). */
const keyOf = (code: unknown, id: number): string => str(code) ?? `odoo-${id}`;

/**
 * Lee maestros del Odoo del cliente y los entrega en la forma que espera el mapping por defecto.
 * `extraFields` son los `x_*` del cliente con mapping aprobado.
 */
export class MasterReader {
  constructor(private readonly odoo: OdooClient) {}

  async byIds(entity: MasterEntity, ids: number[], extraFields: string[] = []): Promise<SourceRecord[]> {
    const s = ODOO_SOURCES[entity];
    const records = await this.odoo.read(s.model, ids, this.fields(entity, extraFields));
    return this.shape(entity, entity === 'proveedor' ? records.filter((r) => Number(r.supplier_rank) > 0) : records);
  }

  /** Página ordenada por `id` a partir de un cursor. `lastId` avanza aunque algún registro se filtre. */
  async page(
    entity: MasterEntity,
    afterId: number,
    limit: number,
    extraFields: string[] = [],
  ): Promise<{ records: SourceRecord[]; lastId: number; done: boolean }> {
    const s = ODOO_SOURCES[entity];
    const rows = await this.odoo.searchRead(s.model, {
      domain: [...s.domain, ['id', '>', afterId]],
      fields: this.fields(entity, extraFields),
      limit,
    });
    return { records: await this.shape(entity, rows), lastId: rows.at(-1)?.id ?? afterId, done: rows.length < limit };
  }

  /**
   * Varios registros con todos sus campos, para descubrir los `x_*` propios del cliente: el primero puede no tenerlos
   * rellenos. Por campo, el primer valor que no está vacío.
   */
  async fieldSample(entity: MasterEntity, limit = 20): Promise<Record<string, unknown>> {
    const s = ODOO_SOURCES[entity];
    const out: Record<string, unknown> = {};
    for (const r of await this.odoo.searchRead(s.model, { domain: s.domain, limit })) {
      for (const [k, v] of Object.entries(r)) if (out[k] === undefined || out[k] === false || out[k] === null) out[k] = v;
    }
    return out;
  }

  /** Un registro con todos sus campos, para descubrir los `x_*` propios del cliente. */
  async sample(entity: MasterEntity): Promise<OdooRecord | null> {
    const s = ODOO_SOURCES[entity];
    return (await this.odoo.searchRead(s.model, { domain: s.domain, limit: 1 }))[0] ?? null;
  }

  private fields(entity: MasterEntity, extra: string[]): string[] {
    return [...new Set([...ODOO_SOURCES[entity].fields, ...extra, 'write_date'])];
  }

  private async shape(entity: MasterEntity, rows: OdooRecord[]): Promise<SourceRecord[]> {
    if (!rows.length) return [];
    if (entity === 'bom') return this.shapeBoms(rows);
    if (entity === 'almacen') {
      const partners = await this.index('res.partner', rows.map((r) => many2oneId(r.partner_id)), ['country_code']);
      return rows.map((r) => ({
        source_id: r.id,
        key: keyOf(r.code, r.id),
        version: versionFromWriteDate(writeDate(r)),
        raw: { ...r, country_code: partners.get(many2oneId(r.partner_id) ?? 0)?.country_code ?? null },
      }));
    }
    return rows.map((r) => ({
      source_id: r.id,
      key: keyOf(entity === 'material' ? r.default_code : r.ref, r.id),
      version: versionFromWriteDate(writeDate(r)),
      raw: r,
    }));
  }

  /** Una BOM reúne cabecera, líneas y los códigos de sus materiales; su versión es la del cambio más reciente. */
  private async shapeBoms(rows: OdooRecord[]): Promise<SourceRecord[]> {
    const lineIds = rows.flatMap((r) => (Array.isArray(r.bom_line_ids) ? (r.bom_line_ids as number[]) : []));
    const lines = await this.index('mrp.bom.line', lineIds, ['product_id', 'product_qty', 'product_uom_id', 'write_date']);
    const products = await this.index(
      'product.product',
      [...rows.map((r) => many2oneId(r.product_id)), ...[...lines.values()].map((l) => many2oneId(l.product_id))],
      ['default_code'],
    );
    const templates = await this.index(
      'product.template',
      rows.filter((r) => many2oneId(r.product_id) === null).map((r) => many2oneId(r.product_tmpl_id)),
      ['default_code'],
    );
    const codeOf = (id: number | null): string | null => (id === null ? null : keyOf(products.get(id)?.default_code, id));

    return rows.map((r) => {
      const own = (Array.isArray(r.bom_line_ids) ? (r.bom_line_ids as number[]) : [])
        .map((id) => lines.get(id))
        .filter((l): l is OdooRecord => l !== undefined);
      const parent =
        codeOf(many2oneId(r.product_id)) ?? str(templates.get(many2oneId(r.product_tmpl_id) ?? 0)?.default_code);
      return {
        source_id: r.id,
        key: keyOf(parent, r.id),
        version: Math.max(...[r, ...own].map((x) => versionFromWriteDate(writeDate(x)))),
        raw: {
          parent_code: parent,
          components: own.map((l) => ({
            material: codeOf(many2oneId(l.product_id)),
            cantidad: l.product_qty,
            udm: many2oneName(l.product_uom_id),
          })),
        },
      };
    });
  }

  private async index(model: string, ids: (number | null)[], fields: string[]): Promise<Map<number, OdooRecord>> {
    const unique = [...new Set(ids.filter((i): i is number => i !== null))];
    return new Map((await this.odoo.read(model, unique, fields)).map((r) => [r.id, r]));
  }
}
