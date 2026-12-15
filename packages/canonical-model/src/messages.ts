import { z } from 'zod';

/** Payload de `data.material|proveedor|bom|almacen`: uno (delta) o hasta 50 registros (carga inicial). */
export const dataPayloadSchema = z.object({
  /** Tenant de la credencial con la que se leyó el dato. Q01 lo compara con el del sobre. */
  credential_tenant_id: z.string(),
  load: z.object({ run_id: z.string(), batch_id: z.string() }).nullable(),
  records: z
    .array(
      z.object({
        source_id: z.number().int().positive(),
        key: z.string().min(1),
        version: z.number().int().nonnegative(),
        raw: z.record(z.string(), z.unknown()),
      }),
    )
    .min(1)
    .max(50),
});
export type DataPayload = z.infer<typeof dataPayloadSchema>;
export type SourceRecord = DataPayload['records'][number];

/** Payload de `data.writeback`. Los nombres de campo se vuelven a comprobar al escribir. */
export const writebackPayloadSchema = z.object({
  credential_tenant_id: z.string(),
  model: z.string(),
  key: z.string(),
  source_id: z.number().int().positive().nullable(),
  vals: z.record(z.string().startsWith('x_brujula_'), z.union([z.string(), z.number(), z.boolean(), z.null()])),
});
export type WritebackPayload = z.infer<typeof writebackPayloadSchema>;
