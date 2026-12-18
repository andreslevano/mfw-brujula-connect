import { z } from 'zod';
import { newEventId, newTraceId } from './ids.js';
import { customerIdSchema, MFW_CUSTOMER_ID, PRODUCTS, tenantIdSchema } from './domain.js';

/** Por encima de este tamaño el payload viaja en `payload_ref` (sección 6.1). */
export const INLINE_PAYLOAD_LIMIT = 64 * 1024;

export const originSchema = z.union([
  z.enum(['odoo_mfw', 'erp', 'brujula']),
  z.templateLiteral(['product:', z.enum(PRODUCTS)]),
]);
export type Origin = z.infer<typeof originSchema>;

export const envelopeSchema = z
  .object({
    event_id: z.string().regex(/^evt_[0-9A-Za-z]{16,40}$/),
    event_type: z.string().regex(/^[a-z]+(\.[a-z_]+)+$/),
    /** Lo pone ingress desde el registro, nunca desde el cuerpo. Sin él: mensaje anterior a la v1.4, de MFW. */
    customer_id: customerIdSchema.default(MFW_CUSTOMER_ID),
    tenant_id: tenantIdSchema,
    object: z.string().regex(/^[a-z_]{2,40}$/),
    object_key: z.string().min(1).max(200),
    version: z.number().int().nonnegative(),
    origin: originSchema,
    occurred_at: z.iso.datetime({ offset: true }),
    received_at: z.iso.datetime({ offset: true }),
    trace_id: z.string().regex(/^[0-9a-f]{32}$/),
    payload_ref: z.string().min(1).optional(),
    payload: z.unknown().optional(),
    /** Sistema de origen configurado (plan, PR 7). Lo pone ingress desde la ruta firmada, nunca desde el cuerpo. */
    source_id: z.string().regex(/^sys_[a-z0-9]{12}$/).optional(),
  })
  .strict()
  .refine((e) => e.payload !== undefined || e.payload_ref !== undefined, {
    message: 'El sobre necesita payload o payload_ref',
  });
export type Envelope = z.infer<typeof envelopeSchema>;

export interface NewEnvelope {
  event_type: string;
  customer_id: string;
  tenant_id: string;
  object: string;
  object_key: string;
  version: number;
  origin: Origin;
  payload: unknown;
  occurred_at?: string;
  received_at?: string;
  trace_id?: string;
  event_id?: string;
  source_id?: string;
}

export function buildEnvelope(input: NewEnvelope, now: Date = new Date()): Envelope {
  const received = input.received_at ?? now.toISOString();
  return envelopeSchema.parse({
    ...input,
    event_id: input.event_id ?? newEventId(now.getTime()),
    trace_id: input.trace_id ?? newTraceId(),
    occurred_at: input.occurred_at ?? received,
    received_at: received,
  });
}
