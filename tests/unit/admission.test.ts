import { describe, expect, it } from 'vitest';
import { admit, SESSION_HOURS } from '../../apps/console/src/lib/admission.js';
import { can, PERMISSIONS, type Permission } from '../../apps/console/src/lib/permissions.js';
import { levelOf, ROLES } from '../../packages/shared/src/domain.js';

const project = (role: string) => ({ role, firebase: {} });
const tenant = (role: string) => ({ role, firebase: { tenant: 'test-only-tenant' } });

describe('admisión de un token (ADR 0027)', () => {
  it('la plataforma entra con el enlace de email, sin segundo factor', () => {
    expect(admit(project('platform_owner'))).toEqual({ ok: true, role: 'platform_owner', level: 'plataforma' });
    expect(admit(project('platform_support'))).toMatchObject({ ok: true, level: 'plataforma' });
  });

  it('un rol de plataforma con un token de cliente se rechaza, y al revés también', () => {
    expect(admit(tenant('platform_owner'))).toEqual({ ok: false, reason: 'nivel' });
    for (const role of ['customer_admin', 'customer_operator', 'customer_viewer', 'end_client_admin']) {
      expect(admit(project(role))).toEqual({ ok: false, reason: 'nivel' });
      expect(admit(tenant(role))).toMatchObject({ ok: true, role });
    }
  });

  it('los roles antiguos y los inventados no entran', () => {
    for (const role of ['mfw_admin', 'mfw_operator', 'mfw_viewer', 'client_admin', 'pending', undefined, 'admin']) {
      expect(admit(project(String(role)))).toEqual({ ok: false, reason: 'sin_rol' });
      expect(admit(tenant(String(role)))).toEqual({ ok: false, reason: 'sin_rol' });
    }
  });

  it('sesiones de 1 hora en plataforma y 4 en cliente (C17)', () => {
    expect(SESSION_HOURS).toMatchObject({ plataforma: 1, cliente: 4 });
  });
});

describe('permisos por rol', () => {
  const all = Object.keys(PERMISSIONS) as Permission[];

  it('customer_viewer solo ve: ninguna acción', () => {
    expect(all.filter((p) => can('customer_viewer', p))).toEqual(['consola.ver']);
  });

  it('la plataforma no actúa dentro de un cliente (C20) ni ve sus datos', () => {
    for (const role of ['platform_owner', 'platform_support'] as const) {
      expect(all.filter((p) => can(role, p)).every((p) => p.startsWith('plataforma.'))).toBe(true);
    }
    expect(can('platform_support', 'plataforma.invitar_admin')).toBe(false);
  });

  it('cada permiso es de un solo nivel', () => {
    for (const p of all) expect(new Set(PERMISSIONS[p].map(levelOf)).size).toBe(1);
  });

  it('todo rol tiene nivel', () => {
    expect(ROLES.map(levelOf)).toEqual(['plataforma', 'plataforma', 'cliente', 'cliente', 'cliente', 'portal']);
  });
});
