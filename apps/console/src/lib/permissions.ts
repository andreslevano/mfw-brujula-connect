import type { Role } from '@brujula/shared/domain';

const ADMIN = ['customer_admin'] as const;
const OPERATE = ['customer_admin', 'customer_operator'] as const;

/**
 * Permisos de la sección 3 del diseño multicliente (ADR 0027 y 0031). Se comprueban siempre en el servidor; la interfaz
 * solo oculta lo que no aplica. `customer_viewer` no tiene ninguna acción: solo ve. Los roles de plataforma no
 * actúan dentro de un cliente (C20): solo ven la lista de clientes e invitan a su primer administrador.
 */
export const PERMISSIONS = {
  'consola.ver': ['customer_admin', 'customer_operator', 'customer_viewer'],
  'provision.reintentar': OPERATE,
  'cuarentena.gestionar': OPERATE,
  'cuarentena.reprocesar_lote': ADMIN,
  'tareas.cerrar': OPERATE,
  'mappings.decidir': OPERATE,
  /** Reenviar o descartar lo que agotó sus reintentos (entregas fallidas). */
  'fallidos.gestionar': OPERATE,
  'erp.probar': OPERATE,
  'erp.rotar': ADMIN,
  'demo.alta': OPERATE,
  'datos.sin_enmascarar': ADMIN,
  'cuentas.gestionar': ADMIN,
  'portal.gestionar': ['end_client_admin'],
  'plataforma.ver': ['platform_owner', 'platform_support'],
  'plataforma.invitar_admin': ['platform_owner'],
  /** Alta, acceso y suspensión de clientes (plan, PR 3). */
  'plataforma.gestionar_clientes': ['platform_owner'],
  /** Añadir y retirar al soporte de la plataforma (plan, PR 12). */
  'plataforma.gestionar_equipo': ['platform_owner'],
  // Sistemas y conexiones de cada cliente (plan, PR 5). Iguales a CONFIG_PERMISSIONS de @brujula/config: un test los compara.
  'sistemas.gestionar': ADMIN,
  'conexiones.editar': ADMIN,
  'conexiones.publicar': ADMIN,
  'conexiones.operar': OPERATE,
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export const ROLE_LABEL: Record<Role, string> = {
  platform_owner: 'Propietario de la plataforma',
  platform_support: 'Soporte de la plataforma',
  customer_admin: 'Administrador',
  customer_operator: 'Operador',
  customer_viewer: 'Auditor',
  end_client_admin: 'Administrador del cliente',
};
