import { describe, expect, it } from 'vitest';
import { fragmentSchema, INVITABLE_ROLES, invitationId, linkFragment, newToken, stateOf, tokenSchema, type Invitation } from '../../apps/console/src/lib/invitations.js';
import { PERMISSIONS } from '../../apps/console/src/lib/permissions.js';
import { CUSTOMER_ROLES, ROLES } from '../../packages/shared/src/domain.js';

const base: Invitation = {
  email: 'test-only@cliente.example', role: 'customer_viewer', customer_id: 'cus_test-only', created_by: 'test-only-admin@cliente.example',
  created_at: '2026-12-15T10:00:00.000Z', expires_at: '2026-12-18T10:00:00.000Z', used_at: null, revoked_at: null, revoked_by: null,
};

describe('invitaciones (ADR 0025 y 0028)', () => {
  it('el token tiene 256 bits y el id es su hash, no el token', () => {
    const t = newToken();
    expect(tokenSchema.safeParse(t).success).toBe(true);
    expect(newToken()).not.toBe(t);
    expect(invitationId(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(invitationId(t)).not.toContain(t);
  });

  it('el enlace lleva el cliente delante del token y se lee de vuelta', () => {
    const t = newToken();
    expect(fragmentSchema.parse(linkFragment('cus_test-only', t))).toEqual({ customerId: 'cus_test-only', token: t });
    expect(fragmentSchema.safeParse(t).success).toBe(false);
    expect(fragmentSchema.safeParse(`cus_x.${t}`).success).toBe(false);
    expect(fragmentSchema.safeParse(`../tenants.${t}`).success).toBe(false);
  });

  it('estado: pendiente, aceptada, revocada o caducada', () => {
    const now = Date.parse('2026-12-16T10:00:00Z');
    expect(stateOf(base, now)).toBe('pendiente');
    expect(stateOf({ ...base, used_at: '2026-12-16T09:00:00.000Z' }, now)).toBe('aceptada');
    expect(stateOf({ ...base, revoked_at: '2026-12-16T09:00:00.000Z' }, now)).toBe('revocada');
    expect(stateOf(base, Date.parse('2026-12-18T10:00:00Z'))).toBe('caducada');
  });

  it('solo se invita a roles de cliente: nunca de plataforma ni de portal, y no queda un rol sin acceso', () => {
    expect([...INVITABLE_ROLES]).toEqual([...CUSTOMER_ROLES]);
    expect(ROLES).not.toContain('pending');
    expect(PERMISSIONS['cuentas.gestionar']).toEqual(['customer_admin']);
    expect(PERMISSIONS['plataforma.invitar_admin']).toEqual(['platform_owner']);
  });
});
