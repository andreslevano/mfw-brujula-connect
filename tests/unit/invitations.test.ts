import { describe, expect, it } from 'vitest';
import { INVITABLE_ROLES, invitationId, newToken, stateOf, tokenSchema, type Invitation } from '../../apps/console/src/lib/invitations.js';
import { PERMISSIONS } from '../../apps/console/src/lib/permissions.js';
import { ROLES } from '../../packages/shared/src/domain.js';

const base: Invitation = {
  email: 'test-only@mfw.example', role: 'mfw_viewer', created_by: 'test-only-admin@mfw.example',
  created_at: '2026-12-15T10:00:00.000Z', expires_at: '2026-12-18T10:00:00.000Z', used_at: null, revoked_at: null, revoked_by: null,
};

describe('invitaciones (ADR 0025)', () => {
  it('el token tiene 256 bits y el id es su hash, no el token', () => {
    const t = newToken();
    expect(tokenSchema.safeParse(t).success).toBe(true);
    expect(newToken()).not.toBe(t);
    expect(invitationId(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(invitationId(t)).not.toContain(t);
  });

  it('estado: pendiente, aceptada, revocada o caducada', () => {
    const now = Date.parse('2026-12-16T10:00:00Z');
    expect(stateOf(base, now)).toBe('pendiente');
    expect(stateOf({ ...base, used_at: '2026-12-16T09:00:00.000Z' }, now)).toBe('aceptada');
    expect(stateOf({ ...base, revoked_at: '2026-12-16T09:00:00.000Z' }, now)).toBe('revocada');
    expect(stateOf(base, Date.parse('2026-12-18T10:00:00Z'))).toBe('caducada');
  });

  it('no se invita como administrador ni como cliente, y no queda un rol sin acceso', () => {
    expect([...INVITABLE_ROLES]).toEqual(['mfw_viewer', 'mfw_operator']);
    expect(ROLES).not.toContain('pending');
    expect(PERMISSIONS['cuentas.gestionar']).toEqual(['mfw_admin']);
  });
});
