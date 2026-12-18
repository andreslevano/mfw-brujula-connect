import type { CatalogStatus } from '@brujula/shared/catalog';
import type { ErpConnection } from '@brujula/shared';
import type { ProvisionState, TenantStatus } from '@brujula/shared/domain';
import { Pill, type Tone } from './index';

const PROVISION: Record<ProvisionState, [string, Tone]> = {
  pendiente: ['Pendiente', 'neutral'],
  en_curso: ['En curso', 'info'],
  activo: ['Activo', 'success'],
  error: ['Error', 'danger'],
  reintentando: ['Reintentando', 'warning'],
  fallido: ['Fallido', 'danger'],
  revocando: ['Revocando', 'warning'],
  revocado: ['Revocado', 'neutral'],
  pendiente_manual: ['Pendiente manual', 'info'],
};
const TENANT: Record<TenantStatus, [string, Tone]> = {
  carga_inicial: ['Carga inicial', 'info'],
  activo: ['Activo', 'success'],
  provision_parcial: ['Provisión parcial', 'warning'],
  baja_en_curso: ['Baja en curso', 'danger'],
  baja_completada: ['Baja completada', 'neutral'],
};
export const RESULT: Record<string, [string, Tone]> = {
  entregado: ['Entregado', 'success'],
  duplicado: ['Ya entregado', 'success'],
  sin_cambios: ['Sin cambios', 'neutral'],
  cuarentena: ['Cuarentena', 'danger'],
  aparcado: ['Aparcado', 'warning'],
  descartado: ['Descartado', 'neutral'],
  rechazado: ['Rechazado', 'danger'],
  error: ['Error, se reintenta', 'warning'],
  ok: ['Correcto', 'success'],
  aceptado: ['Aceptado', 'success'],
  eco_descartado: ['Eco descartado', 'neutral'],
  sin_destino: ['Sin destino', 'neutral'],
  producto_no_activo: ['Producto no activo', 'neutral'],
  tenant_mismatch: ['Tenant no coincide', 'danger'],
  invalid_signature: ['Firma inválida', 'danger'],
  timestamp_out_of_window: ['Fuera de ventana', 'danger'],
  nonce_reused: ['Envío repetido', 'danger'],
  invalid_body: ['Cuerpo inválido', 'danger'],
  conexion_revocada: ['Conexión revocada', 'neutral'],
  aprobado: ['Aprobado', 'success'],
  rechazada: ['Rechazado', 'neutral'],
};
const humanize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');

export function ProvisionPill({ state }: { state: ProvisionState }) {
  const [label, tone] = PROVISION[state];
  return <Pill tone={tone}>{label}</Pill>;
}
export function TenantPill({ status }: { status: TenantStatus }) {
  const [label, tone] = TENANT[status];
  return <Pill tone={tone}>{label}</Pill>;
}
export function ResultPill({ result }: { result: string }) {
  const [label, tone] = RESULT[result] ?? [humanize(result), 'neutral' as const];
  return <Pill tone={tone}>{label}</Pill>;
}
export const provisionLabel = (s: ProvisionState): string => PROVISION[s][0];

const ERP: Record<ErpConnection['status'], [string, Tone]> = { conectado: ['Conectado', 'success'], error: ['Error de conexión', 'danger'], revocado: ['Revocado', 'neutral'] };
export function ErpPill({ status }: { status: ErpConnection['status'] }) {
  const [label, tone] = ERP[status];
  return <Pill tone={tone}>{label}</Pill>;
}

/** Estado de una ficha del catálogo (ADR 0030), con palabra además de color. */
const CATALOG_STATUS: Record<CatalogStatus, [string, Tone]> = {
  LIVE: ['Disponible', 'success'],
  WAITING_API: ['Esperando la API del fabricante', 'warning'],
  PLANNED: ['Previsto', 'neutral'],
};
export function CatalogPill({ status }: { status: CatalogStatus }) {
  const [label, tone] = CATALOG_STATUS[status];
  return <Pill tone={tone}>{label}</Pill>;
}

/** Estado de un sistema configurado: credencial, última prueba y caducidad. */
export function SystemPill({ system }: { system: { auth: { secret_ref: string | null; expires_at: string | null }; last_test: { ok: boolean } | null; status: string } }) {
  if (system.status !== 'activo') return <Pill tone="neutral">Desactivado</Pill>;
  if (!system.auth.secret_ref) return <Pill tone="warning">Sin credencial</Pill>;
  if (system.auth.expires_at && Date.parse(system.auth.expires_at) < Date.now()) return <Pill tone="danger">Credencial caducada</Pill>;
  if (!system.last_test) return <Pill tone="info">Sin probar</Pill>;
  return system.last_test.ok ? <Pill tone="success">Conectado</Pill> : <Pill tone="danger">Error de conexión</Pill>;
}
