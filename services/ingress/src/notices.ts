import { OBJECT_BY_MODEL, versionFromWriteDate } from '@brujula/canonical-model';
import { tenantIdSchema } from '@brujula/shared';
import { z } from 'zod';

const writeDate = z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/, 'formato AAAA-MM-DD HH:MM:SS');

/** Aviso mínimo de Odoo (sección 7.1). `origin` y `tenant_id` son opcionales y los pone `brujula_connector`. */
const odooNotice = z.strictObject({
  model: z.string(),
  id: z.number().int().positive(),
  write_date: writeDate,
  action: z.enum(['create', 'write', 'unlink']),
  origin: z.literal('brujula').optional(),
  tenant_id: z.string().max(80).optional(),
});

export const odooMfwNotice = odooNotice.extend({ model: z.literal('res.partner') });
export const erpNotice = odooNotice.extend({
  model: z.string().refine((m) => Object.hasOwn(OBJECT_BY_MODEL, m), 'modelo no admitido'),
});

/**
 * Resultado de un producto.
 * TODO(brujula): la definición no fija este cuerpo; confirmarlo con el equipo de Norte.
 */
export const productNotice = z.strictObject({
  tenant_id: tenantIdSchema,
  object: z.enum(['huella']),
  key: z.string().min(1).max(200),
  version: z.number().int().nonnegative(),
  occurred_at: z.iso.datetime({ offset: true }),
  data: z.record(z.string(), z.unknown()),
});

export const noticeVersion = (n: { write_date: string }): number => versionFromWriteDate(n.write_date);
export const noticeDate = (n: { write_date: string }): string => new Date(noticeVersion(n) * 1000).toISOString();
