import { z } from 'zod';
import { UNITS } from './units.js';

export const ENTITIES = ['cliente', 'usuario', 'proveedor', 'material', 'bom', 'almacen', 'pedido', 'huella'] as const;
export type Entity = (typeof ENTITIES)[number];
export const entitySchema = z.enum(ENTITIES);

/** Maestros que viajan por el plano de datos en la v1. `pedido` es fase 2. */
export const MASTER_ENTITIES = ['almacen', 'proveedor', 'material', 'bom'] as const;
export type MasterEntity = (typeof MASTER_ENTITIES)[number];
export const isMaster = (e: string): e is MasterEntity => (MASTER_ENTITIES as readonly string[]).includes(e);

const text = z.string().trim().min(1).max(500);
const code = z.string().trim().min(1).max(200);
const country = z.string().regex(/^[A-Z]{2}$/, 'país ISO 3166-1 alfa-2');
/** Admite cualquier texto: que pertenezca al catálogo lo decide Q04, no el tipo. */
const unit = z.string().trim().min(1).max(40);

const meta = {
  tenant_id: z.string().min(1),
  version: z.number().int().nonnegative(),
  source_ref: z.string().min(1),
};

export const clienteSchema = z.strictObject({
  ...meta,
  id: z.string().min(1),
  razon_social: text,
  id_fiscal: text,
  pais: country,
  contacto_email: z.email().nullable(),
});

export const usuarioSchema = z.strictObject({ ...meta, id: code, email: z.email(), nombre: text, rol: text });

export const proveedorSchema = z.strictObject({
  ...meta,
  codigo: code,
  razon_social: text,
  id_fiscal: text,
  pais_origen: country.nullable(),
  geolocalizacion: z.string().max(20_000).nullable().optional(),
});

export const envaseSchema = z.strictObject({
  material: text.nullable().optional(),
  peso_g: z.number().nullable().optional(),
  pct_reciclado: z.number().nullable().optional(),
});

export const materialSchema = z.strictObject({
  ...meta,
  codigo: code,
  nombre: text,
  udm: unit,
  peso_kg: z.number(),
  categoria: text.nullable().optional(),
  envase: envaseSchema.nullable().optional(),
});

export const bomSchema = z.strictObject({
  ...meta,
  material_padre: code,
  componentes: z.array(z.strictObject({ material: code, cantidad: z.number().positive(), udm: unit })).min(1).max(2_000),
});

export const almacenSchema = z.strictObject({ ...meta, codigo: code, nombre: text, pais: country.nullable() });

export const pedidoSchema = z.strictObject({
  ...meta,
  numero: code,
  tipo: z.enum(['compra', 'venta']),
  fecha: z.iso.date(),
  contraparte: text,
  lineas: z.array(
    z.strictObject({ material: code, cantidad: z.number(), udm: z.enum(UNITS), precio: z.number().nullable() }),
  ),
});

export const huellaSchema = z.strictObject({
  ...meta,
  material: code,
  kg_co2e: z.number().nonnegative(),
  l_agua: z.number().nonnegative().nullable().optional(),
  metodologia: text,
  calculado_en: z.iso.datetime({ offset: true }),
});

export const ENTITY_SCHEMAS = {
  cliente: clienteSchema,
  usuario: usuarioSchema,
  proveedor: proveedorSchema,
  material: materialSchema,
  bom: bomSchema,
  almacen: almacenSchema,
  pedido: pedidoSchema,
  huella: huellaSchema,
} as const;

export type Proveedor = z.infer<typeof proveedorSchema>;
export type Material = z.infer<typeof materialSchema>;
export type Bom = z.infer<typeof bomSchema>;
export type Almacen = z.infer<typeof almacenSchema>;
export type Huella = z.infer<typeof huellaSchema>;

/** Campo que identifica el registro en su origen y en los productos. */
export const NATURAL_KEY: Record<Entity, string> = {
  cliente: 'id',
  usuario: 'id',
  proveedor: 'codigo',
  material: 'codigo',
  bom: 'material_padre',
  almacen: 'codigo',
  pedido: 'numero',
  huella: 'material',
};

export type Classification = 'pii' | 'comercial';

/** Clasificación de campos (sección 9): decide el enmascarado en logs y en la consola. */
export const CLASSIFICATION: Record<Entity, Record<string, Classification>> = {
  cliente: { contacto_email: 'pii' },
  usuario: { email: 'pii', nombre: 'pii' },
  proveedor: {
    codigo: 'comercial',
    razon_social: 'comercial',
    id_fiscal: 'comercial',
    pais_origen: 'comercial',
    geolocalizacion: 'comercial',
  },
  material: {},
  bom: {},
  almacen: {},
  pedido: { contraparte: 'comercial', 'lineas.precio': 'comercial' },
  huella: {},
};

export const ENTITY_INFO: Record<Entity, { label: string; owner: string; version: string; phase: 1 | 2 }> = {
  cliente: { label: 'Cliente', owner: 'Odoo MFW', version: 'v0', phase: 1 },
  usuario: { label: 'Usuario', owner: 'IdP', version: 'v0', phase: 1 },
  proveedor: { label: 'Proveedor', owner: 'ERP del cliente', version: 'v0', phase: 1 },
  material: { label: 'Material', owner: 'ERP del cliente', version: 'v0', phase: 1 },
  bom: { label: 'BOM', owner: 'ERP del cliente', version: 'v0', phase: 1 },
  almacen: { label: 'Almacén', owner: 'ERP del cliente', version: 'v0', phase: 1 },
  pedido: { label: 'Pedido', owner: 'ERP del cliente', version: 'v0', phase: 2 },
  huella: { label: 'Huella', owner: 'Norte', version: 'v0', phase: 1 },
};

/** JSON Schema de cada entidad, para compartir el modelo fuera de TypeScript. */
export function entityJsonSchema(entity: Entity): unknown {
  return z.toJSONSchema(ENTITY_SCHEMAS[entity]);
}

const META_FIELDS = new Set(Object.keys(meta));
export function entityFields(entity: Entity): string[] {
  return Object.keys(ENTITY_SCHEMAS[entity].shape).filter((f) => !META_FIELDS.has(f));
}
