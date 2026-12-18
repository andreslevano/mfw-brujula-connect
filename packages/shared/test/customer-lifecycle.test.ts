import { describe, expect, it } from 'vitest';
import { NEW_SLUG_MAX, slugFromName, validNewSlug } from '../src/customer-lifecycle.js';
import { tenantConfig } from '../src/idp.js';

describe('identificador de un cliente nuevo', () => {
  it('sale del nombre sin acentos, en minúsculas y recortado', () => {
    expect(slugFromName('Ñandú Logística, S.L.')).toBe('nandu-logistica-s');
    expect(slugFromName('  ACME  ')).toBe('acme');
    expect(slugFromName('Una empresa con un nombre muy largo').length).toBeLessThanOrEqual(NEW_SLUG_MAX);
  });
  it('solo vale con letra al principio, sin guion al final y hasta el máximo', () => {
    expect(validNewSlug('acme')).toBe(true);
    expect(validNewSlug('1acme')).toBe(false);
    expect(validNewSlug('acme-')).toBe(false);
    expect(validNewSlug('a--b')).toBe(false);
    expect(validNewSlug('a'.repeat(NEW_SLUG_MAX + 1))).toBe(false);
  });
  it('el nombre del tenant cabe entero en Identity Platform: dos slugs distintos, dos tenants distintos', () => {
    const a = 'a'.repeat(NEW_SLUG_MAX);
    const b = `${'a'.repeat(NEW_SLUG_MAX - 1)}b`;
    expect(tenantConfig('c', a).displayName).toBe(`c-${a}`);
    expect(tenantConfig('c', a).displayName).not.toBe(tenantConfig('c', b).displayName);
  });
});
