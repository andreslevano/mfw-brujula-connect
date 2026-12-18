import { entitySchema, MASTER_ENTITIES } from '@brujula/canonical-model';
import { customerIdSchema, tenantIdSchema } from '@brujula/shared';
import { z } from 'zod';
import { AUTH_METHODS, connectorTypeSchema } from './catalog.js';

/**
 * Modelo de configuración de conexiones (ADR 0021 y diseño multicliente §5 y §6): todo es de un cliente.
 * Ningún secreto: las credenciales viven en Secret Manager y aquí solo hay su referencia.
 */
const iso = z.string();
const isoOrNull = z.string().nullable();
const actor = z.string().min(1).max(200);

export const systemIdSchema = z.string().regex(/^sys_[a-z0-9]{12}$/, 'Identificador de sistema no válido');
export const connectionIdSchema = z.string().regex(/^con_[a-z0-9]{12}$/, 'Identificador de conexión no válido');
/** Estable entre versiones. En lo migrado es el nombre del producto (`avocat`, `norte`), para conservar las claves. */
export const targetIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{1,39}$/, 'Identificador de destino no válido');
const masterEntitySchema = z.enum(MASTER_ENTITIES);

/**
 * Dueño de un sistema (diseño multicliente §5.1): siempre un cliente y, si es de uno de sus clientes finales, también
 * ese cliente final. Sale de la sesión, nunca de lo que diga el formulario.
 */
export const ownerSchema = z.object({ customer_id: customerIdSchema, tenant_id: tenantIdSchema.nullable() });
export type Owner = z.infer<typeof ownerSchema>;

export const systemSchema = z.object({
  type: connectorTypeSchema,
  name: z.string().min(1).max(120),
  owner: ownerSchema,
  /** Según el `config` del tipo. Nunca credenciales. */
  config: z.record(z.string(), z.unknown()),
  auth: z.object({
    method: z.enum(AUTH_METHODS),
    /** Nombre del secreto en Secret Manager (`sys-{id}-…`), o `null` mientras no hay credencial. */
    secret_ref: z.string().nullable().default(null),
    expires_at: isoOrNull.default(null),
    rotated_at: isoOrNull.default(null),
  }),
  /**
   * Firma de los webhooks de un origen (diseño §6.3): el secreto se enseña una sola vez. Al rotar, el anterior sigue
   * valiendo hasta `previous_until` (24 horas) y después se revoca.
   */
  webhook: z
    .object({ secret_ref: z.string(), previous_ref: z.string().nullable(), previous_until: isoOrNull, rotated_at: iso })
    .nullable()
    .default(null),
  last_test: z.object({ at: iso, ok: z.boolean(), latency_ms: z.number().int(), error: z.string().nullable() }).nullable().default(null),
  status: z.enum(['activo', 'desactivado']),
  rev: z.number().int().nonnegative(),
  created_at: iso,
  created_by: actor,
  updated_at: iso,
  updated_by: actor,
});
export type System = z.infer<typeof systemSchema>;

export const FILTER_OPS = ['eq', 'ne', 'in', 'not_in', 'exists', 'gt', 'lt'] as const;
const scalar = z.union([z.string().max(200), z.number(), z.boolean()]);
export const filterSchema = z
  .object({ field: z.string().min(1).max(100), op: z.enum(FILTER_OPS), value: z.union([scalar, z.array(scalar).max(100)]).optional() })
  .refine((f) => (f.op === 'exists' ? f.value === undefined : f.value !== undefined), 'Falta el valor del filtro')
  .refine((f) => (f.op === 'in' || f.op === 'not_in') === Array.isArray(f.value) || f.op === 'exists', 'Los operadores in y not_in van con una lista');
export type Filter = z.infer<typeof filterSchema>;

/** Origen → canónico, como los mappings de hoy (`mappings/…`). */
export const specMappingSchema = z.object({
  source: z.string().min(1).max(200),
  canonical: z.string().min(1).max(100),
  status: z.enum(['propuesto', 'aprobado', 'rechazado']),
  confidence: z.number().min(0).max(100).default(100),
  decided_by: z.string().nullable().default(null),
});
export type SpecMapping = z.infer<typeof specMappingSchema>;

export const targetObjectSchema = z.object({
  entity: masterEntitySchema,
  /** Contrato: solo estos campos canónicos salen hacia el destino. */
  fields: z.array(z.string().min(1).max(100)).max(200),
  /** Todos con Y. */
  filters: z.array(filterSchema).max(20).default([]),
  mapping: z.array(specMappingSchema).max(300).default([]),
});
export type TargetObject = z.infer<typeof targetObjectSchema>;

export const returnSchema = z.object({
  entity: entitySchema,
  /** Campo canónico → campo del origen. Solo `x_brujula_*` (sección 11). */
  writeback: z.record(z.string().min(1).max(100), z.string().regex(/^x_brujula_[a-z0-9_]{1,60}$/, 'Solo se escribe en campos x_brujula_*')),
});

export const specTargetSchema = z.object({
  target_id: targetIdSchema,
  system_id: systemIdSchema,
  objects: z.array(targetObjectSchema).max(10),
  returns: z.array(returnSchema).max(10).default([]),
});
export type SpecTarget = z.infer<typeof specTargetSchema>;

/** Un borrador puede estar incompleto: la validación es la que exige objetos y destinos. */
export const connectionSpecSchema = z.object({
  objects: z.array(masterEntitySchema).max(MASTER_ENTITIES.length),
  trigger: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('webhook') }),
    z.object({ kind: z.literal('poll'), every_minutes: z.number().int().min(5).max(1440) }),
  ]),
  targets: z.array(specTargetSchema).max(20),
});
export type ConnectionSpec = z.infer<typeof connectionSpecSchema>;

export const VERSION_STATES = ['borrador', 'validada', 'publicada', 'sustituida'] as const;
export type VersionState = (typeof VERSION_STATES)[number];

export const findingSchema = z.object({
  level: z.enum(['error', 'aviso']),
  code: z.string(),
  message: z.string(),
  target_id: z.string().nullable().default(null),
  entity: z.string().nullable().default(null),
});
export type Finding = z.infer<typeof findingSchema>;

export const versionSchema = z.object({
  n: z.number().int().positive(),
  state: z.enum(VERSION_STATES),
  spec: connectionSpecSchema,
  spec_sha256: z.string(),
  validation: z
    .object({ at: iso, by: actor, ok: z.boolean(), spec_sha256: z.string(), findings: z.array(findingSchema) })
    .nullable()
    .default(null),
  published: z.object({ at: iso, by: actor }).nullable().default(null),
  created_at: iso,
  created_by: actor,
  updated_at: iso,
  updated_by: actor,
});
export type Version = z.infer<typeof versionSchema>;

export const connectionSchema = z.object({
  customer_id: customerIdSchema,
  /** Cliente final al que pertenece la conexión, o `null` si es del propio cliente. */
  tenant_id: tenantIdSchema.nullable(),
  name: z.string().min(1).max(120),
  source_system_id: systemIdSchema,
  published_version: z.number().int().positive().nullable(),
  draft_version: z.number().int().positive().nullable(),
  /** Versiones publicadas, en orden: el rollback vuelve a la penúltima. */
  publish_history: z.array(z.number().int().positive()),
  last_version: z.number().int().nonnegative(),
  status: z.enum(['borrador', 'publicada', 'desactivada']),
  rev: z.number().int().nonnegative(),
  created_at: iso,
  created_by: actor,
  updated_at: iso,
  updated_by: actor,
});
export type Connection = z.infer<typeof connectionSchema>;

/** Estado de ejecución de un destino: fuera de las versiones, lo cambia un operador sin publicar. */
export const targetStateSchema = z.object({
  enabled: z.boolean(),
  changed_by: actor,
  changed_at: iso,
});
export type TargetState = z.infer<typeof targetStateSchema>;

/** Se incrementa al publicar o hacer rollback en un cliente: invalida las cachés de configuración. */
export const configEpochSchema = z.object({ epoch: z.number().int().nonnegative(), updated_at: iso });
