import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND_FILES, displaySize } from '../../apps/console/src/components/brand/brand-files.js';

const root = resolve(import.meta.dirname, '../..');
const png = (path: string): { w: number; h: number } => {
  const b = readFileSync(resolve(root, path));
  expect(b.subarray(1, 4).toString()).toBe('PNG');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
};
const sha = (path: string): string => createHash('sha256').update(readFileSync(resolve(root, path))).digest('hex');

describe('logo (ADR 0022)', () => {
  it('los logos servidos son idénticos byte a byte a los del export', () => {
    const served = readdirSync(resolve(root, 'apps/console/public/brand'));
    expect(served.length).toBeGreaterThan(0);
    for (const f of served) expect(sha(`apps/console/public/brand/${f}`), f).toBe(sha(`design-system/v1/claude-design/logos/${f}`));
  });

  it('el tamaño declarado de cada archivo es el real', () => {
    for (const f of Object.values(BRAND_FILES)) expect(png(`apps/console/public${f.src}`), f.src).toEqual({ w: f.w, h: f.h });
  });

  it('nunca se muestra a más de la mitad de su tamaño en píxeles', () => {
    // Usos reales: barra lateral (32), cabeceras (40), portadas (280 de ancho).
    expect(() => displaySize('escudoNegativo', { height: 32 })).not.toThrow();
    expect(() => displaySize('escudo', { height: 40 })).not.toThrow();
    expect(() => displaySize('lockupHorizontal', { width: 280 })).not.toThrow();
    expect(() => displaySize('escudoNegativo', { height: 62 })).toThrow(/supera la mitad/);
    expect(() => displaySize('lockupHorizontal', { width: 433 })).toThrow(/supera la mitad/);
  });
});
