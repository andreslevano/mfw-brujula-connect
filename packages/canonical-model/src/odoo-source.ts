import type { MasterEntity } from './entities.js';
import { getPath, setPath } from './paths.js';
import { normalizeUnit } from './units.js';

/**
 * Cómo se lee cada maestro del Odoo del cliente. `fields` son los campos estándar; los `x_*` propios del cliente
 * se añaden solo cuando un operador (o una confianza ≥ 90 %) aprueba su mapping.
 */
export interface OdooSource {
  model: string;
  domain: unknown[];
  fields: string[];
}

export const ODOO_SOURCES: Record<MasterEntity, OdooSource> = {
  material: {
    model: 'product.product',
    domain: [],
    fields: ['default_code', 'name', 'uom_id', 'weight', 'categ_id'],
  },
  proveedor: {
    model: 'res.partner',
    domain: [['supplier_rank', '>', 0]],
    fields: ['ref', 'name', 'vat', 'country_code', 'supplier_rank'],
  },
  bom: { model: 'mrp.bom', domain: [], fields: ['product_id', 'product_tmpl_id', 'bom_line_ids'] },
  almacen: { model: 'stock.warehouse', domain: [], fields: ['code', 'name', 'partner_id'] },
};

export const OBJECT_BY_MODEL: Record<string, MasterEntity> = Object.fromEntries(
  Object.entries(ODOO_SOURCES).map(([entity, s]) => [s.model, entity as MasterEntity]),
);

export interface FieldMapping {
  source: string;
  canonical: string;
}

/** Mapping por defecto: campos estándar de Odoo. `bom` y `almacen` llegan ya resueltos por `erp-connector`. */
export const DEFAULT_MAPPINGS: Record<MasterEntity, FieldMapping[]> = {
  material: [
    { source: 'default_code', canonical: 'codigo' },
    { source: 'name', canonical: 'nombre' },
    { source: 'uom_id', canonical: 'udm' },
    { source: 'weight', canonical: 'peso_kg' },
    { source: 'categ_id', canonical: 'categoria' },
  ],
  proveedor: [
    { source: 'ref', canonical: 'codigo' },
    { source: 'name', canonical: 'razon_social' },
    { source: 'vat', canonical: 'id_fiscal' },
    { source: 'country_code', canonical: 'pais_origen' },
  ],
  bom: [
    { source: 'parent_code', canonical: 'material_padre' },
    { source: 'components', canonical: 'componentes' },
  ],
  almacen: [
    { source: 'code', canonical: 'codigo' },
    { source: 'name', canonical: 'nombre' },
    { source: 'country_code', canonical: 'pais' },
  ],
};

/** Campos canónicos que el Mapper IA puede proponer para campos `x_*` del cliente. */
export const MAPPABLE_FIELDS: Record<MasterEntity, string[]> = {
  material: ['envase.material', 'envase.peso_g', 'envase.pct_reciclado'],
  proveedor: ['geolocalizacion'],
  bom: [],
  almacen: [],
};

const NULLABLE = new Set(['categoria', 'pais', 'pais_origen', 'geolocalizacion']);

/** Odoo devuelve `false` en los campos vacíos y `[id, nombre]` en los many2one. */
function fromOdoo(value: unknown): unknown {
  if (value === false || value === undefined || value === '') return null;
  if (Array.isArray(value) && value.length === 2 && typeof value[0] === 'number' && typeof value[1] === 'string') {
    return value[1];
  }
  return value;
}

/** Aplica el mapping aprobado y normaliza unidades y países. No valida: eso es trabajo de QAQC. */
export function canonicalize(
  raw: Record<string, unknown>,
  mapping: FieldMapping[],
  meta: { tenant_id: string; version: number; source_ref: string },
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...meta };
  for (const m of mapping) {
    let value = fromOdoo(getPath(raw, m.source));
    if (typeof value === 'string') {
      value = value.trim();
      if (m.canonical === 'udm') value = normalizeUnit(value as string);
      if (m.canonical === 'pais' || m.canonical === 'pais_origen') value = (value as string).toUpperCase();
    }
    if (value === null && !NULLABLE.has(m.canonical) && !m.canonical.includes('.')) continue;
    if (m.canonical === 'componentes' && Array.isArray(value)) {
      value = value.map((c: Record<string, unknown>) => ({
        ...c,
        udm: typeof c.udm === 'string' ? normalizeUnit(c.udm) : c.udm,
      }));
    }
    setPath(out, m.canonical, value);
  }
  return out;
}

/** Campos `x_brujula_*` donde se escribe cada resultado en el ERP del cliente (flujo C). */
export const WRITEBACK_FIELDS = {
  huella: {
    model: 'product.product',
    entity: 'material' as const,
    fields: {
      kg_co2e: 'x_brujula_kg_co2e',
      l_agua: 'x_brujula_l_agua',
      metodologia: 'x_brujula_metodologia',
      calculado_en: 'x_brujula_calculado_en',
    } as Record<string, string>,
  },
};
export const WRITEBACK_VERSION_FIELD = 'x_brujula_version';
export const WRITEBACK_PREFIX = 'x_brujula_';

/**
 * Versión de un registro a partir de `write_date` (UTC, resolución de segundos), en segundos desde 1970.
 */
export function versionFromWriteDate(writeDate: string): number {
  const ms = Date.parse(`${writeDate.slice(0, 19).replace(' ', 'T')}Z`);
  if (Number.isNaN(ms)) throw new Error('write_date no válido');
  return Math.floor(ms / 1000);
}
