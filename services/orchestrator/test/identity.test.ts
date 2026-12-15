import { afterEach, describe, expect, it, vi } from 'vitest';
import { clientTenantConfig, FirebaseIdentityService } from '../src/identity.js';

describe('tenant de Identity Platform por cliente', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('entra solo por enlace de email; nadie se registra ni se borra desde el navegador', () => {
    expect(clientTenantConfig('tn_andes-101')).toEqual({
      displayName: 't-andes-101',
      allowPasswordSignup: true,
      enableEmailLinkSignin: true,
      enableAnonymousUser: false,
      client: { permissions: { disabledUserSignup: true, disabledUserDeletion: true } },
    });
  });

  it('el nombre cumple las reglas de Identity Platform', () => {
    const { displayName } = clientTenantConfig('tn_Cliente_con-un-nombre_largo---');
    expect(displayName).toMatch(/^[a-zA-Z][a-zA-Z0-9-]{3,19}$/);
    expect(displayName.endsWith('-')).toBe(false);
  });

  it('crea el tenant en una sola llamada, con esa configuración', async () => {
    vi.stubEnv('FIREBASE_AUTH_EMULATOR_HOST', '127.0.0.1:9099');
    const fetchMock = vi.fn(async () =>
      Response.json({ name: 'projects/demo-brujula/tenants/t-andes-101-abcde', displayName: 't-andes-101' }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const id = await new FirebaseIdentityService('demo-brujula').createIdpTenant('tn_andes-101');
    expect(id).toBe('t-andes-101-abcde');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v2/projects/demo-brujula/tenants');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual(clientTenantConfig('tn_andes-101'));
  });

  it('si Identity Platform falla, no da el tenant por creado', async () => {
    vi.stubEnv('FIREBASE_AUTH_EMULATOR_HOST', '127.0.0.1:9099');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    await expect(new FirebaseIdentityService('demo-brujula').createIdpTenant('tn_x-1')).rejects.toMatchObject({
      code: 'idp_tenant_failed',
      retryable: true,
    });
  });
});
