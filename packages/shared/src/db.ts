import {
  Firestore,
  type CollectionReference,
  type DocumentData,
  type DocumentReference,
  type FirestoreDataConverter,
} from '@google-cloud/firestore';
import { z } from 'zod';
import { customerIdSchema, MFW_CUSTOMER_ID, productSchema, provisionStateSchema, tenantIdSchema, tenantStatusSchema } from './domain.js';
import { docId } from './ids.js';
import type { Runtime } from './runtime.js';

const iso = z.string();
const isoOrNull = z.string().nullable();

/** Cliente de la plataforma (ADR 0026). `idp_tenant_id` es su tenant de Identity Platform (ADR 0028). */
export const CUSTOMER_STATUSES = ['activo', 'suspendido'] as const;
export const customerSchema = z.object({
  name: z.string().min(1).max(200),
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,48}$/),
  status: z.enum(CUSTOMER_STATUSES),
  idp_tenant_id: z.string().nullable().default(null),
  /** Capacidad de provisión en productos de MFW (flujos A y D). Solo la tiene MobilityForWork. */
  provisioning: z.boolean().default(false),
  /** A quién puede invitar su `customer_admin` (C16): a cualquier email o solo a los de sus dominios verificados (PR 4). */
  invite_scope: z.enum(['cualquiera', 'dominios_verificados']).default('cualquiera'),
  /** Entrada por dominio (§4.4): quien tenga email de un dominio verificado del cliente puede pedir acceso. La decide su administrador. */
  auto_join: z.boolean().default(false),
  created_at: iso,
  updated_at: iso,
});
export type Customer = z.infer<typeof customerSchema>;

export const tenantSchema = z.object({
  /** Cliente al que pertenece este cliente final. No cambia nunca. */
  customer_id: customerIdSchema.default(MFW_CUSTOMER_ID),
  name: z.string(),
  tax_id: z.string(),
  country: z.string(),
  admin_email: z.string().nullable().default(null),
  odoo_mfw_partner_id: z.number().int(),
  idp_tenant_id: z.string().nullable().default(null),
  status: tenantStatusSchema,
  contracted: z.array(productSchema),
  created_at: iso,
  updated_at: iso,
  baja_started_at: isoOrNull.default(null),
  baja_completed_at: isoOrNull.default(null),
  sessions_revoked_at: isoOrNull.default(null),
  erp_disabled_at: isoOrNull.default(null),
  /**
   * Por dónde van sus datos (plan, PR 8). `null`: la ruta de la v1, a todo lo contratado con el contrato entero. Con una
   * conexión, lo que lee la conexión ERP de la v1 se entrega según esa conexión publicada (flujos B y E).
   */
  routing: z.object({ connection_id: z.string(), since: iso, by: z.string() }).nullable().default(null),
  /** Última comprobación de paridad entre la v1 y una conexión publicada. La escribe el pipeline, que la calcula. */
  routing_check: z
    .object({
      connection_id: z.string(),
      version: z.number().int().positive(),
      ok: z.boolean(),
      records: z.number().int().nonnegative(),
      differences: z.number().int().nonnegative(),
      checked_at: iso,
      by: z.string(),
    })
    .nullable()
    .default(null),
});
export type Tenant = z.infer<typeof tenantSchema>;

export const provisioningSchema = z.object({
  state: provisionStateSchema,
  product_tenant_id: z.string().nullable().default(null),
  attempts: z.number().int().default(0),
  last_error: z.string().nullable().default(null),
  first_error_at: isoOrNull.default(null),
  next_retry_at: isoOrNull.default(null),
  /** El producto se activó pero la carga de sus maestros aún no se ha podido lanzar. */
  load_pending: z.boolean().default(false),
  updated_at: iso,
});
export type Provisioning = z.infer<typeof provisioningSchema>;

export const ERP_STATUSES = ['conectado', 'error', 'revocado'] as const;
export const erpConnectionSchema = z.object({
  odoo_url: z.string(),
  service_user: z.string(),
  secret_ref: z.string(),
  webhook_secret_ref: z.string(),
  key_created_at: iso,
  key_expires_at: iso,
  last_test_at: isoOrNull.default(null),
  last_test_error: z.string().nullable().default(null),
  last_event_at: isoOrNull.default(null),
  status: z.enum(ERP_STATUSES),
});
export type ErpConnection = z.infer<typeof erpConnectionSchema>;

export const LOAD_STATUSES = ['en_curso', 'validando', 'completada', 'fallida'] as const;
export const loadCountsSchema = z.object({
  read: z.number().int().default(0),
  valid: z.number().int().default(0),
  quarantined: z.number().int().default(0),
  parked: z.number().int().default(0),
  discarded: z.number().int().default(0),
});
export type LoadCounts = z.infer<typeof loadCountsSchema>;
export const initialLoadSchema = z.object({
  objects: z.array(z.string()),
  cursor_by_object: z.record(z.string(), z.object({ last_id: z.number().int(), done: z.boolean() })),
  counts: loadCountsSchema,
  causes: z.record(z.string(), z.number().int()).default({}),
  status: z.enum(LOAD_STATUSES),
  report: z
    .object({
      quality_pct: z.number(),
      main_causes: z.array(z.object({ cause: z.string(), count: z.number().int() })),
    })
    .nullable()
    .default(null),
  error: z.string().nullable().default(null),
  lease_until: isoOrNull.default(null),
  lease_owner: z.string().nullable().default(null),
  started_at: iso,
  finished_at: isoOrNull.default(null),
});
export type InitialLoad = z.infer<typeof initialLoadSchema>;

/**
 * `initial_load/{runId}/batches/{id}`: `erp-connector` marca `committed` al avanzar el cursor y `pipeline` marca
 * `processed` con el resultado. Así los dos servicios no compiten por el mismo documento.
 */
export const loadBatchSchema = loadCountsSchema.extend({
  committed: z.boolean().default(false),
  processed: z.boolean().default(false),
  causes: z.record(z.string(), z.number().int()).default({}),
});
export type LoadBatch = z.infer<typeof loadBatchSchema>;

export const quarantineSchema = z.object({
  customer_id: customerIdSchema.default(MFW_CUSTOMER_ID),
  tenant_id: z.string(),
  object: z.string(),
  object_key: z.string(),
  product: productSchema.nullable().default(null),
  rule_id: z.string(),
  message: z.string(),
  payload_ref: z.string(),
  /** Sobre del evento sin payload, para reprocesar conservando traza y versión. */
  event: z.record(z.string(), z.unknown()).nullable().default(null),
  ai_suggestion: z
    .object({
      text: z.string(),
      confidence: z.number(),
      patch: z.object({ field: z.string(), value: z.unknown() }).nullable(),
    })
    .nullable()
    .default(null),
  cause_group: z.string(),
  status: z.enum(['abierta', 'resuelta', 'descartada']),
  created_at: iso,
  updated_at: iso,
  resolved_by: z.string().nullable().default(null),
});
export type Quarantine = z.infer<typeof quarantineSchema>;

export const parkedSchema = z.object({
  customer_id: customerIdSchema.default(MFW_CUSTOMER_ID),
  tenant_id: z.string(),
  object: z.string(),
  document_key: z.string(),
  product: productSchema,
  waits_for: z.object({ object: z.string(), key: z.string(), product: productSchema }),
  payload_ref: z.string(),
  event: z.record(z.string(), z.unknown()),
  attempts: z.number().int().default(0),
  status: z.enum(['esperando', 'caducado']),
  created_at: iso,
  next_retry_at: iso,
  expires_at: iso,
});
export type Parked = z.infer<typeof parkedSchema>;

/**
 * Disyuntor de un destino (plan, PR 7; ADR 0023). Lo comparten todas las instancias del pipeline: tras 5 fallos
 * seguidos se abre 5 minutos y, mientras tanto, lo que va a ese destino espera en aparcados.
 */
export const breakerSchema = z.object({
  failures: z.number().int().nonnegative(),
  open_until: iso.nullable(),
  last_error: z.string().max(300).nullable(),
  updated_at: iso,
});
export type Breaker = z.infer<typeof breakerSchema>;

/**
 * Mensaje que agotó sus reintentos y acabó en una DLQ. Aquí solo metadatos; el sobre completo, con el
 * dato del ERP, va a Storage (`payload_ref`). Un id por topic, evento y destino: si vuelve a fallar tras reenviarlo,
 * se reabre el mismo documento.
 */
export const failedMessageSchema = z.object({
  topic: z.string(),
  event_id: z.string(),
  event_type: z.string().nullable(),
  customer_id: z.string().nullable(),
  tenant_id: z.string().nullable(),
  object: z.string().nullable(),
  object_key: z.string().nullable(),
  target_id: z.string().nullable(),
  source_id: z.string().nullable(),
  first_failed_at: iso,
  last_failed_at: iso,
  times: z.number().int().positive(),
  /** Id del último mensaje de Pub/Sub recogido: la entrega es al menos una vez y el mismo puede llegar dos veces. */
  last_message_id: z.string().nullable().default(null),
  status: z.enum(['pendiente', 'reenviado', 'descartado']),
  payload_ref: z.string().nullable(),
  decided_by: z.string().nullable(),
  decided_at: iso.nullable(),
});
export type FailedMessage = z.infer<typeof failedMessageSchema>;

export const mappingFieldSchema = z.object({
  source: z.string(),
  canonical: z.string(),
  target: z.string(),
  confidence: z.number().min(0).max(100),
  status: z.enum(['propuesto', 'aprobado', 'rechazado']),
  decided_by: z.string().nullable().default(null),
});
export type MappingField = z.infer<typeof mappingFieldSchema>;
export const mappingSchema = z.object({
  customer_id: customerIdSchema.default(MFW_CUSTOMER_ID),
  tenant_id: z.string(),
  object: z.string(),
  product: productSchema,
  version: z.number().int(),
  fields: z.array(mappingFieldSchema),
  updated_at: iso,
});
export type Mapping = z.infer<typeof mappingSchema>;

export const taskSchema = z.object({
  customer_id: customerIdSchema.default(MFW_CUSTOMER_ID),
  tenant_id: z.string(),
  product: productSchema,
  kind: z.enum(['alta', 'baja']),
  title: z.string(),
  detail: z.string(),
  status: z.enum(['abierta', 'hecha', 'cancelada']),
  created_at: iso,
  done_by: z.string().nullable().default(null),
  done_at: isoOrNull.default(null),
});
export type Task = z.infer<typeof taskSchema>;

/** Última versión procesada de cada registro y qué se entregó a cada producto (Q07, Q08 y anti-eco). */
export const recordStateSchema = z.object({
  customer_id: customerIdSchema.default(MFW_CUSTOMER_ID),
  tenant_id: z.string(),
  object: z.string(),
  object_key: z.string(),
  version: z.number().int(),
  event_id: z.string(),
  content_sha: z.string(),
  source_id: z.number().int().nullable().default(null),
  /** Tiene algún documento abierto en `quarantine`, general o de un solo producto. */
  quarantined: z.boolean().default(false),
  delivered: z.record(z.string(), z.object({ version: z.number().int(), sha: z.string() })).default({}),
  updated_at: iso,
});
export type RecordState = z.infer<typeof recordStateSchema>;

/** Última escritura de Brújula en el ERP por registro: permite reconocer su eco. */
export const writebackStateSchema = z.object({
  customer_id: customerIdSchema.default(MFW_CUSTOMER_ID),
  tenant_id: z.string(),
  model: z.string(),
  record_id: z.number().int(),
  version: z.number().int(),
  sha: z.string(),
  updated_at: iso,
});
export type WritebackState = z.infer<typeof writebackStateSchema>;

/** Valida con zod todo lo que se lee de Firestore. */
function converter<T extends DocumentData>(schema: z.ZodType<T>): FirestoreDataConverter<T> {
  return {
    toFirestore: (data) => data as DocumentData,
    fromFirestore: (snap) => schema.parse(snap.data()),
  };
}

export class Db {
  constructor(readonly fs: Firestore) {}

  private col<T extends DocumentData>(path: string, schema: z.ZodType<T>): CollectionReference<T> {
    return this.fs.collection(path).withConverter(converter(schema));
  }

  get customers(): CollectionReference<Customer> {
    return this.col('customers', customerSchema);
  }
  customer(id: string): DocumentReference<Customer> {
    return this.customers.doc(customerIdSchema.parse(id));
  }
  get tenants(): CollectionReference<Tenant> {
    return this.col('tenants', tenantSchema);
  }
  tenant(id: string): DocumentReference<Tenant> {
    return this.tenants.doc(tenantIdSchema.parse(id));
  }
  provisioning(tenantId: string): CollectionReference<Provisioning> {
    return this.col(`tenants/${tenantIdSchema.parse(tenantId)}/provisioning`, provisioningSchema);
  }
  erpConnection(tenantId: string): DocumentReference<ErpConnection> {
    return this.col(`tenants/${tenantIdSchema.parse(tenantId)}/erp_connection`, erpConnectionSchema).doc('current');
  }
  initialLoads(tenantId: string): CollectionReference<InitialLoad> {
    return this.col(`tenants/${tenantIdSchema.parse(tenantId)}/initial_load`, initialLoadSchema);
  }
  loadBatches(tenantId: string, runId: string): CollectionReference<LoadBatch> {
    return this.col(`${this.initialLoads(tenantId).path}/${runId}/batches`, loadBatchSchema);
  }
  get quarantine(): CollectionReference<Quarantine> {
    return this.col('quarantine', quarantineSchema);
  }
  get parked(): CollectionReference<Parked> {
    return this.col('parked', parkedSchema);
  }
  /** Un documento por destino (`breakers/{destino}`). */
  breaker(target: string): DocumentReference<Breaker> {
    return this.col('breakers', breakerSchema).doc(target);
  }
  get failedMessages(): CollectionReference<FailedMessage> {
    return this.col('failed_messages', failedMessageSchema);
  }
  get mappings(): CollectionReference<Mapping> {
    return this.col('mappings', mappingSchema);
  }
  mapping(tenantId: string, object: string, product: string): DocumentReference<Mapping> {
    return this.mappings.doc(`${tenantId}_${object}_${product}`);
  }
  get tasks(): CollectionReference<Task> {
    return this.col('tasks', taskSchema);
  }
  get recordStates(): CollectionReference<RecordState> {
    return this.col('record_state', recordStateSchema);
  }
  recordState(tenantId: string, object: string, key: string): DocumentReference<RecordState> {
    return this.recordStates.doc(docId(tenantId, object, key));
  }
  writebackState(tenantId: string, model: string, id: number): DocumentReference<WritebackState> {
    return this.col('writeback_state', writebackStateSchema).doc(docId(tenantId, model, id));
  }

  /** Un tenant de baja no existe para el plano de datos. */
  async activeTenant(id: string): Promise<Tenant | null> {
    const t = (await this.tenant(id).get()).data();
    return t && t.status !== 'baja_en_curso' && t.status !== 'baja_completada' ? t : null;
  }
}

export function createDb(rt: Runtime): Db {
  return new Db(new Firestore({ projectId: rt.project, ignoreUndefinedProperties: true }));
}
