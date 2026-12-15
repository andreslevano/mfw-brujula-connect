import { describe, expect, it } from 'vitest';
import { FirebaseIdentityService } from '../../services/orchestrator/src/identity.js';

// Cada cliente tiene su tenant de Identity Platform: entra solo por enlace de email y nadie se registra solo.
const project = 'demo-brujula';
const host = () => {
  const h = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (!h) throw new Error('Falta el emulador de Auth');
  return h;
};

async function readTenant(id: string): Promise<Record<string, unknown>> {
  const res = await fetch(`http://${host()}/identitytoolkit.googleapis.com/v2/projects/${project}/tenants/${id}`, {
    headers: { authorization: 'Bearer owner' },
  });
  expect(res.status).toBe(200);
  return (await res.json()) as Record<string, unknown>;
}

describe('tenants de Identity Platform', () => {
  // El emulador no guarda `client.permissions` ni bloquea el registro: eso lo cubre
  // services/orchestrator/test/identity.test.ts, y en prd se comprueba tras el despliegue (docs/REPORT.md).
  it('se crean con enlace de email y sin contraseña', async () => {
    const id = await new FirebaseIdentityService(project).createIdpTenant('tn_identidad-prueba');
    const t = await readTenant(id);
    expect(t).toMatchObject({
      displayName: 't-identidad-prueba',
      allowPasswordSignup: true,
      enableEmailLinkSignin: true,
    });
    expect(t.enableAnonymousUser ?? false).toBe(false);
  });

});
