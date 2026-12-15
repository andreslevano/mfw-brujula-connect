import type { Role } from '@brujula/shared/domain';

/** Permisos de la sección 2. Se comprueban siempre en el servidor; la interfaz solo oculta lo que no aplica. */
export const PERMISSIONS = {
  'consola.ver': ['mfw_admin', 'mfw_operator', 'mfw_viewer'],
  'provision.reintentar': ['mfw_admin', 'mfw_operator'],
  'cuarentena.gestionar': ['mfw_admin', 'mfw_operator'],
  'cuarentena.reprocesar_lote': ['mfw_admin'],
  'tareas.cerrar': ['mfw_admin', 'mfw_operator'],
  'mappings.decidir': ['mfw_admin', 'mfw_operator'],
  'erp.probar': ['mfw_admin', 'mfw_operator'],
  'erp.rotar': ['mfw_admin'],
  'demo.alta': ['mfw_admin', 'mfw_operator'],
  'datos.sin_enmascarar': ['mfw_admin'],
  'portal.gestionar': ['client_admin'],
  'cuentas.gestionar': ['mfw_admin'],
  // Conexiones configurables (ADR 0021). Iguales a CONFIG_PERMISSIONS de @brujula/config: un test los compara.
  'sistemas.gestionar': ['mfw_admin'],
  'conexiones.editar': ['mfw_admin'],
  'conexiones.publicar': ['mfw_admin'],
  'conexiones.operar': ['mfw_admin', 'mfw_operator'],
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export const ROLE_LABEL: Record<Role, string> = {
  mfw_admin: 'Administrador MFW',
  mfw_operator: 'Operador MFW',
  mfw_viewer: 'Auditor MFW',
  client_admin: 'Administrador del cliente',
  pending: 'Pendiente de activación',
};
