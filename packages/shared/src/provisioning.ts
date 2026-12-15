import type { Db, InitialLoad, Provisioning } from './db.js';
import { BrujulaError } from './errors.js';
import type { ProvisionState, TenantStatus } from './domain.js';

/** Transiciones permitidas por cliente × producto (sección 5.2; ampliaciones en el ADR 0014). */
const TRANSITIONS: Record<ProvisionState, readonly ProvisionState[]> = {
  pendiente: ['en_curso', 'revocando'],
  en_curso: ['activo', 'error', 'revocando'],
  error: ['reintentando', 'revocando'],
  reintentando: ['activo', 'error', 'fallido', 'revocando'],
  fallido: ['reintentando', 'revocando'],
  activo: ['revocando'],
  revocando: ['revocado'],
  revocado: ['pendiente', 'pendiente_manual'],
  pendiente_manual: ['activo', 'revocando', 'revocado'],
};

export function canTransition(from: ProvisionState, to: ProvisionState): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: ProvisionState, to: ProvisionState): void {
  if (!canTransition(from, to)) {
    throw new BrujulaError('invalid_transition', `Transición no permitida: ${from} → ${to}`, { status: 409 });
  }
}

/** Plazo total de reintentos antes de pasar a `fallido`. */
export const RETRY_WINDOW_MS = 24 * 3_600_000;

/** Espera exponencial desde 1 min con tope de 30 min. */
export function retryDelayMs(attempts: number): number {
  return Math.min(60_000 * 2 ** Math.max(0, attempts - 1), 30 * 60_000);
}

const TROUBLED: readonly ProvisionState[] = ['error', 'reintentando', 'fallido'];

/** Estado agregado del cliente (sección 5.3). */
export function aggregateStatus(input: {
  leaving: boolean;
  /** Sesiones revocadas y credencial del ERP desactivada. Solo cuenta en una baja. */
  leavingStepsDone?: boolean;
  provisioning: Pick<Provisioning, 'state'>[];
  needsErpData: boolean;
  loadStatuses: InitialLoad['status'][];
}): TenantStatus {
  if (input.leaving) {
    const done = input.leavingStepsDone !== false && input.provisioning.every((p) => p.state === 'revocado');
    return done ? 'baja_completada' : 'baja_en_curso';
  }
  if (input.provisioning.some((p) => TROUBLED.includes(p.state))) return 'provision_parcial';
  if (input.needsErpData && !input.loadStatuses.includes('completada')) return 'carga_inicial';
  return 'activo';
}

/** Recalcula y guarda el estado agregado. Lo usan todos los servicios que cambian algo del cliente. */
export async function refreshTenantStatus(
  db: Db,
  tenantId: string,
  needsErpData: (contracted: readonly string[]) => boolean,
): Promise<TenantStatus | null> {
  return db.fs.runTransaction(async (tx) => {
    const ref = db.tenant(tenantId);
    const tenant = (await tx.get(ref)).data();
    if (!tenant) return null;
    const provisioning = (await tx.get(db.provisioning(tenantId))).docs.map((d) => d.data());
    const loads = (await tx.get(db.initialLoads(tenantId))).docs.map((d) => d.data().status);
    const status = aggregateStatus({
      leaving: tenant.baja_started_at !== null,
      leavingStepsDone: tenant.sessions_revoked_at !== null && tenant.erp_disabled_at !== null,
      provisioning,
      needsErpData: needsErpData(tenant.contracted),
      loadStatuses: loads,
    });
    if (status !== tenant.status) {
      const now = new Date().toISOString();
      tx.update(ref, {
        status,
        updated_at: now,
        ...(status === 'baja_completada' ? { baja_completed_at: now } : {}),
      });
    }
    return status;
  });
}
