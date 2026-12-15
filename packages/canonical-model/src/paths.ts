/** Lectura y escritura por ruta con puntos (`envase.pct_reciclado`). */
export function getPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, k) => {
    return acc !== null && typeof acc === 'object' && Object.hasOwn(acc, k) ? (acc as Record<string, unknown>)[k] : undefined;
  }, obj);
}

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);

export function setPath(obj: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split('.');
  if (keys.some((k) => FORBIDDEN.has(k))) return;
  let cur = obj;
  for (const k of keys.slice(0, -1)) {
    const next = cur[k];
    if (next === null || typeof next !== 'object') cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[keys[keys.length - 1] as string] = value;
}
