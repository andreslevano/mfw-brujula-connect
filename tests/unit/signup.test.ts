import { describe, expect, it } from 'vitest';
import { can, PERMISSIONS, type Permission } from '../../apps/console/src/lib/permissions.js';
import { inviteCodeMatches, ipKey } from '../../apps/console/src/lib/signup.js';

describe('código de invitación', () => {
  it('solo vale el código exacto de 4 cifras', () => {
    expect(inviteCodeMatches('0427', '0427')).toBe(true);
    expect(inviteCodeMatches('0428', '0427')).toBe(false);
    expect(inviteCodeMatches('427', '0427')).toBe(false);
    expect(inviteCodeMatches('04270', '04270')).toBe(false);
  });
  it('sin código guardado, o con uno que no son 4 cifras, el registro está cerrado', () => {
    expect(inviteCodeMatches('0427', null)).toBe(false);
    expect(inviteCodeMatches('abcd', 'abcd')).toBe(false);
  });
  it('de la IP solo queda un hash, y solo cuenta la primera de la cadena', () => {
    const key = ipKey('198.51.100.7, 10.0.0.1');
    expect(key).toMatch(/^ip-[0-9a-f]{32}$/);
    expect(key).not.toContain('198');
    expect(ipKey('198.51.100.7')).toBe(key);
    expect(ipKey(null)).toMatch(/^ip-/);
  });
});

describe('cuentas pendientes', () => {
  it('una cuenta pendiente no tiene ningún permiso', () => {
    for (const p of Object.keys(PERMISSIONS) as Permission[]) expect(can('pending', p), p).toBe(false);
  });
  it('solo un administrador activa o rechaza cuentas', () => {
    expect(PERMISSIONS['cuentas.gestionar']).toEqual(['mfw_admin']);
  });
});
