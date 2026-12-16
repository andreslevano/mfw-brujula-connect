import { CLASSIFICATION, ENTITIES, NATURAL_KEY, type Entity } from '@brujula/canonical-model';
import type { Role } from '@brujula/shared/domain';
import { can } from './permissions';

const TZ = 'Europe/Madrid';
// `always`: en es-ES los números de cuatro cifras se quedarían sin punto (1234 en vez de 1.234).
const num = new Intl.NumberFormat('es-ES', { useGrouping: 'always', maximumFractionDigits: 1 } as Intl.NumberFormatOptions);
const date = new Intl.DateTimeFormat('es-ES', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });
const time = new Intl.DateTimeFormat('es-ES', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

export const fmtNumber = (n: number): string => num.format(n);
export const fmtPercent = (n: number): string => `${num.format(n)} %`;
export const fmtDate = (iso: string | null): string => (iso ? date.format(new Date(iso)).replace(/\./g, '') : '—');
export const fmtTime = (iso: string | null): string => (iso ? time.format(new Date(iso)) : '—');
export const fmtDateTime = (iso: string | null): string => (iso ? `${fmtDate(iso)}, ${fmtTime(iso)}` : '—');
export const fmtMs = (ms: number | null): string =>
  ms === null ? '—' : ms < 1000 ? `${num.format(ms)} ms` : `${num.format(ms / 1000)} s`;
export const daysUntil = (iso: string): number => Math.floor((Date.parse(iso) - Date.now()) / 86_400_000);
export const plural = (n: number, one: string, many: string): string => `${fmtNumber(n)} ${n === 1 ? one : many}`;

/** Medianoche de hoy en Madrid, en ISO. */
export function startOfToday(now = new Date()): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, Number(p.value)]),
  );
  return new Date(now.getTime() - ((parts.hour ?? 0) * 3600 + (parts.minute ?? 0) * 60 + (parts.second ?? 0)) * 1000 - now.getMilliseconds()).toISOString();
}

export function maskEmail(role: Role, email: string | null): string {
  if (!email) return '—';
  if (can(role, 'datos.sin_enmascarar') || !email.includes('@')) return email;
  const [user = '', domain] = email.split('@');
  return `${user.slice(0, 1)}•••@${domain}`;
}

/** Nombre del cliente de una fila de auditoría; los eventos de seguridad pueden no tener cliente. */
export const tenantName = (names: Map<string, string>, id: string | null): string => (id ? (names.get(id) ?? id) : '—');

/** La clave de un proveedor es un dato comercial: solo la ve completa `customer_admin` (regla 6), y el portal la suya. */
export function maskKey(role: Role, object: string | null, key: string | null): string {
  if (!key) return '—';
  if (can(role, 'datos.sin_enmascarar') || role === 'end_client_admin') return key;
  const entity = ENTITIES.find((e): e is Entity => e === object);
  if (!entity || !CLASSIFICATION[entity][NATURAL_KEY[entity]]) return key;
  return `${key.slice(0, 3)}•••${key.slice(-1)}`;
}
