import { createHash, randomBytes, randomUUID } from 'node:crypto';

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Identificador de evento ordenable en el tiempo: `evt_` + 10 caracteres de tiempo + 16 aleatorios (ULID). */
export function newEventId(now: number = Date.now()): string {
  let time = '';
  let t = now;
  for (let i = 0; i < 10; i++) {
    time = CROCKFORD[t % 32] + time;
    t = Math.floor(t / 32);
  }
  let random = '';
  for (const b of randomBytes(16)) random += CROCKFORD[b % 32];
  return `evt_${time}${random}`;
}

/** Identificador de traza compatible con W3C Trace Context (32 hex). */
export function newTraceId(): string {
  return randomBytes(16).toString('hex');
}

export function newUuid(): string {
  return randomUUID();
}

export function sha256Hex(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

/** JSON con claves ordenadas: dos objetos iguales producen siempre el mismo hash. */
export function stableStringify(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

export function hashObject(value: unknown): string {
  return sha256Hex(stableStringify(value));
}

/** Id opaco: estos ids llegan al navegador y no deben revelar la clave del registro. */
export function opaqueId(...parts: (string | number)[]): string {
  return sha256Hex(docId(...parts)).slice(0, 32);
}

/** Id de documento de Firestore seguro a partir de partes arbitrarias (una clave del ERP puede llevar `/`). */
export function docId(...parts: (string | number)[]): string {
  const raw = parts.map((p) => encodeURIComponent(String(p)).replace(/\./g, '%2E')).join('__');
  return raw.length <= 400 ? raw : `${raw.slice(0, 300)}__${sha256Hex(raw)}`;
}
