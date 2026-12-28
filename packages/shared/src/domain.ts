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

/** Cliente de la plataforma (ADR 0026): la empresa que contrata. Los `tenant_id` son sus clientes finales. */
export const customerIdSchema = z.string().regex(/^cus_[a-z0-9][a-z0-9-]{1,48}$/, 'customer_id no válido');
export type CustomerId = z.infer<typeof customerIdSchema>;
/**
 * Primer cliente. Lo que se escribió antes de la v1.4 no lleva `customer_id` y es todo suyo: al leerlo,
 * la falta de cliente se interpreta como este. Todo lo que se escribe desde la v1.4 lo lleva explícito.
 */
export const MFW_CUSTOMER_ID = 'cus_mobilityforwork';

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

/**
 * Roles por nivel de Identity Platform (ADR 0027 y 0028). Un rol solo vale con un token de su nivel:
 * - plataforma: nivel de proyecto, solo con el enlace de email; las cuentas las crea el bootstrap;
 * - cliente: el tenant de Identity Platform de cada cliente; las cuentas llegan por invitación;
 * - portal: el tenant de cada cliente final; la cuenta la crea la provisión.
 */
export const PLATFORM_ROLES = ['platform_owner', 'platform_support'] as const;
export const CUSTOMER_ROLES = ['customer_admin', 'customer_operator', 'customer_viewer'] as const;
export const PORTAL_ROLES = ['end_client_admin'] as const;
export const ROLES = [...PLATFORM_ROLES, ...CUSTOMER_ROLES, ...PORTAL_ROLES] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;
export type CustomerRole = (typeof CUSTOMER_ROLES)[number];
export const customerRoleSchema = z.enum(CUSTOMER_ROLES);

export const LEVELS = ['plataforma', 'cliente', 'portal'] as const;
export type Level = (typeof LEVELS)[number];
export function levelOf(role: Role): Level {
  if ((PLATFORM_ROLES as readonly string[]).includes(role)) return 'plataforma';
  return (CUSTOMER_ROLES as readonly string[]).includes(role) ? 'cliente' : 'portal';
}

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
  | 'breaker_open'
  | 'failed_messages'
  | 'domain_suspended';
