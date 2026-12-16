import { describe, expect, it } from 'vitest';
import { CATALOG, isAvailable } from '../src/catalog.js';

describe('catálogo de sistemas (ADR 0030)', () => {
  it('ninguna ficha está en LIVE sin su plugin', () => {
    expect(CATALOG.filter((e) => e.status === 'LIVE' && !e.plugin).map((e) => e.type)).toEqual([]);
  });
  it('solo LIVE con plugin cuenta como disponible', () => {
    expect(CATALOG.filter(isAvailable).every((e) => e.status === 'LIVE')).toBe(true);
    expect(CATALOG.filter(isAvailable).map((e) => e.type)).toEqual(['odoo-19', 'avocat', 'norte']);
  });
  it('tipos únicos y cada ficha con al menos un papel', () => {
    expect(new Set(CATALOG.map((e) => e.type)).size).toBe(CATALOG.length);
    expect(CATALOG.every((e) => e.roles.length > 0)).toBe(true);
  });
});
