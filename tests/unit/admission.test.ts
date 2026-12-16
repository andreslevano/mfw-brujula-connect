import { describe, expect, it } from 'vitest';
import { admit, SESSION_HOURS } from '../../apps/console/src/lib/admission.js';
import { can, PERMISSIONS, type Permission } from '../../apps/console/src/lib/permissions.js';
import { levelOf, ROLES } from '../../packages/shared/src/domain.js';

/** Tokens simulados: el emulador no admite TOTP (prueba C12). */
const project = (role: string, second?: string) => ({ role, firebase: { sign_in_second_factor: second } });
const tenant = (role: string) => ({ role, firebase: { tenant: 'test-only-tenant' } });
const strict = { requireTotp: true };

describe('admisión de un token (ADR 0027)', () => {
  it('plataforma sin TOTP no tiene sesión; con TOTP, sí', () => {
    expect(admit(project('platform_owner'), strict)).toEqual({ ok: false, reason: 'segundo_factor' });
    expect(admit(project('platform_owner', 'phone'), strict)).toEqual({ ok: false, reason: 'segundo_factor' });
    expect(admit(project('platform_owner', 'totp'), strict)).toEqual({ ok: true, role: 'platform_owner', level: 'plataforma' });
    expect(admit(project('platform_support', 'totp'), strict)).toMatchObject({ ok: true, level: 'plataforma' });
  });

  it('un rol de plataforma con un token de cliente se rechaza, y al revés también', () => {
    expect(admit({ ...tenant('platform_owner'), firebase: { tenant: 'test-only-tenant', sign_in_second_factor: 'totp' } }, strict)).toEqual({ ok: false, reason: 'nivel' });
    for (const role of ['customer_admin', 'customer_operator', 'customer_viewer', 'end_client_admin']) {
      expect(admit(project(role, 'totp'), strict)).toEqual({ ok: false, reason: 'nivel' });
      expect(admit(tenant(role), strict)).toMatchObject({ ok: true, role });
    }
  });

  it('los roles antiguos y los inventados no entran', () => {
    for (const role of ['mfw_admin', 'mfw_operator', 'mfw_viewer', 'client_admin', 'pending', undefined, 'admin']) {
      expect(admit(project(String(role), 'totp'), strict)).toEqual({ ok: false, reason: 'sin_rol' });
      expect(admit(tenant(String(role)), strict)).toEqual({ ok: false, reason: 'sin_rol' });
    }
  });

  it('en local no se exige TOTP, pero el nivel sí', () => {
    expect(admit(project('platform_owner'), { requireTotp: false })).toMatchObject({ ok: true });
    expect(admit(tenant('platform_owner'), { requireTotp: false })).toEqual({ ok: false, reason: 'nivel' });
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
