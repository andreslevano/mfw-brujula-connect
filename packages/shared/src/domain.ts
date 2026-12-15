import { z } from 'zod';

export const PRODUCTS = ['avocat', 'norte', 'sur', 'wm_suite', 'manglai'] as const;
export const productSchema = z.enum(PRODUCTS);
export type Product = z.infer<typeof productSchema>;

export const PRODUCT_LABEL: Record<Product, string> = {
  avocat: 'Avocat',
  norte: 'Norte',
  sur: 'Sur',
  wm_suite: 'WM Suite',
  manglai: 'Manglai',
};

/** Productos con adaptador de API en la v1. El resto se provisiona en modo asistido (tarea manual). */
export const API_PRODUCTS = ['avocat', 'norte'] as const satisfies readonly Product[];
export type ApiProduct = (typeof API_PRODUCTS)[number];
export function isApiProduct(p: Product): p is ApiProduct {
  return (API_PRODUCTS as readonly string[]).includes(p);
}

/** Productos que devuelven resultados por webhook (sección 7.1). */
export const RESULT_PRODUCTS = ['norte', 'sur', 'wm_suite'] as const satisfies readonly Product[];

export const tenantIdSchema = z.string().regex(/^tn_[a-z0-9][a-z0-9-]{0,60}$/, 'tenant_id no válido');

export const PROVISION_STATES = [
  'pendiente',
  'en_curso',
  'activo',
  'error',
  'reintentando',
  'fallido',
  'revocando',
  'revocado',
  'pendiente_manual',
] as const;
export const provisionStateSchema = z.enum(PROVISION_STATES);
export type ProvisionState = z.infer<typeof provisionStateSchema>;

export const TENANT_STATUSES = [
  'carga_inicial',
  'activo',
  'provision_parcial',
  'baja_en_curso',
  'baja_completada',
] as const;
export const tenantStatusSchema = z.enum(TENANT_STATUSES);
export type TenantStatus = z.infer<typeof tenantStatusSchema>;

/** `pending`: cuenta creada desde la web con el código de invitación; no ve nada hasta que un admin la activa. */
export const ROLES = ['mfw_admin', 'mfw_operator', 'mfw_viewer', 'client_admin', 'pending'] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

export function slugify(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\b(s\.?a\.?c?\.?s?|s\.?l\.?u?|ltda|spa)\.?(?=\s*$)/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  return slug || 'cliente';
}

/** Etiquetas estables de alerta: Terraform crea una métrica de logs por cada una (módulo `monitoring`). */
export type AlertLabel =
  | 'provision_failed'
  | 'revoke_overdue'
  | 'parked_expired'
  | 'erp_key_expiring'
  | 'erp_connection_error'
  | 'security_event'
  | 'signup_limited';
