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

describe('catálogo por cliente (C9)', () => {
  it('los productos de MobilityForWork solo los ve MobilityForWork', async () => {
    const { visibleTo } = await import('../src/catalog.js');
    const mfwOnly = ['avocat', 'norte', 'sur', 'manglai', 'wm-suite'];
    const other = CATALOG.filter((e) => visibleTo(e, 'cus_test-only-otro')).map((e) => e.type);
    for (const t of mfwOnly) expect(other).not.toContain(t);
    expect(other).toContain('odoo-19');
    expect(CATALOG.filter((e) => visibleTo(e, 'cus_mobilityforwork')).length).toBe(CATALOG.length);
  });
  it('cada producto del plano de control tiene su ficha', async () => {
    const { catalogOf } = await import('../src/catalog.js');
    const { PRODUCTS } = await import('../src/domain.js');
    for (const p of PRODUCTS) expect(catalogOf(p)?.availableTo).toEqual(['cus_mobilityforwork']);
  });
});
