/**
 * Enmascarado de logs (reglas 2 y 6 de la sección 11). Dos capas:
 *  - por nombre de campo: secretos, PII y datos comerciales;
 *  - por patrón en cualquier texto: tokens, claves, emails.
 */
const SECRET_KEY =
  /(secret(?!_ref)|password|passwd|api_?key|token|authorization|cookie|signature|credential|private_?key|assertion|invitation)/i;

const PII_KEYS = new Set([
  'email',
  'contacto_email',
  'admin_email',
  'nombre_usuario',
  'phone',
  'telefono',
  'id_fiscal',
  'tax_id',
  'vat',
  'razon_social',
  'geolocalizacion',
  'contraparte',
  'precio',
]);

const PATTERNS: [RegExp, string][] = [
  [/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 [oculto]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(\.[A-Za-z0-9_-]+)?/g, '[jwt oculto]'],
  [/\bAIza[0-9A-Za-z_-]{30,}/g, '[clave oculta]'],
  [/\bya29\.[0-9A-Za-z_-]{10,}/g, '[token oculto]'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[clave privada oculta]'],
  [/\b(client_secret|api_key|apikey|access_token|refresh_token|password|secret)(["']?\s*[=:]\s*["']?)[^\s"'&,}]+/gi, '$1$2[oculto]'],
  [/\b[0-9a-z]*test-only-[0-9a-z-]+/gi, '[secreto de prueba oculto]'],
  [/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email oculto]'],
];

export function maskText(text: string): string {
  return PATTERNS.reduce((acc, [re, to]) => acc.replace(re, to), text);
}

export function maskValue(value: unknown, key = '', depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (key && SECRET_KEY.test(key)) return '[oculto]';
  if (key && PII_KEYS.has(key.toLowerCase())) return '[dato personal o comercial]';
  if (typeof value === 'string') return maskText(value);
  if (typeof value !== 'object') return value;
  if (depth > 8) return '[…]';
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    const extra = value as Error & { code?: unknown };
    return {
      type: value.name,
      message: maskText(value.message),
      code: extra.code,
      stack: value.stack ? maskText(value.stack) : undefined,
    };
  }
  if (Buffer.isBuffer(value)) return `[${value.length} bytes]`;
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => maskValue(v, '', depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskValue(v, k, depth + 1)]));
}

/** Oculta un valor dejando ver solo su forma: sirve de ejemplo para el Mapper IA (regla 10). */
export function maskSample(value: unknown): unknown {
  if (value === null || value === undefined || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isInteger(value) ? 0 : 0.1;
  if (typeof value === 'string') {
    return value.slice(0, 40).replace(/\p{Lu}/gu, 'X').replace(/\p{Ll}/gu, 'x').replace(/\d/g, '9');
  }
  if (Array.isArray(value)) return value.slice(0, 3).map(maskSample);
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskSample(v)]));
  }
  return null;
}
