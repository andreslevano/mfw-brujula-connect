import { BrujulaError } from '@brujula/shared';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type TenantAwareAuth } from 'firebase-admin/auth';
import { GoogleAuth } from 'google-auth-library';
import { z } from 'zod';

/** Identidad del portal: un tenant de Identity Platform por cliente y un `client_admin` sin contraseña. */
export interface IdentityService {
  createIdpTenant(displayName: string): Promise<string>;
  /** Crea o reactiva al administrador. Entra con un enlace de un solo uso por email (regla 9). */
  ensureClientAdmin(idpTenantId: string, tenantId: string, email: string): Promise<void>;
  /** Desactiva a los usuarios y revoca sus refresh tokens: las sesiones abiertas dejan de valer. */
  revokeAll(idpTenantId: string): Promise<number>;
  deleteIdpTenant(idpTenantId: string): Promise<void>;
}

/**
 * Configuración de cada tenant de cliente. El SDK de Admin no permite desactivar el registro,
 * así que el tenant se crea con la API REST de Identity Platform, en una sola llamada:
 * - email con enlace, sin contraseña;
 * - nadie se da de alta ni se borra desde el navegador: las cuentas solo las crea la provisión.
 */
export function clientTenantConfig(displayName: string) {
  return {
    // Identity Platform solo admite 4–20 caracteres, letras, números y guiones, empezando por letra.
    displayName: `t-${displayName.replace(/^tn_/, '').replace(/[^a-z0-9-]/g, '')}`.slice(0, 20).replace(/-+$/, ''),
    allowPasswordSignup: true,
    enableEmailLinkSignin: true,
    enableAnonymousUser: false,
    client: { permissions: { disabledUserSignup: true, disabledUserDeletion: true } },
  };
}

const createdTenant = z.object({ name: z.string().regex(/\/tenants\/[^/]+$/) });

export class FirebaseIdentityService implements IdentityService {
  private readonly auth;
  private readonly google = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  constructor(private readonly project: string) {
    const app = getApps()[0] ?? initializeApp({ projectId: project });
    this.auth = getAuth(app);
  }
  private tenant(id: string): TenantAwareAuth {
    return this.auth.tenantManager().authForTenant(id);
  }

  async createIdpTenant(displayName: string): Promise<string> {
    const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
    const base = emulator ? `http://${emulator}/identitytoolkit.googleapis.com` : 'https://identitytoolkit.googleapis.com';
    // El emulador acepta cualquier token con el valor `owner`; en GCP, el de la cuenta del servicio.
    const token = emulator ? 'owner' : await this.google.getAccessToken();
    const res = await fetch(`${base}/v2/projects/${this.project}/tenants`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(clientTenantConfig(displayName)),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      // Solo el estado: el cuerpo de error puede repetir datos del cliente.
      throw new BrujulaError('idp_tenant_failed', `Identity Platform respondió ${res.status} al crear el tenant`, {
        retryable: res.status >= 500 || res.status === 429,
      });
    }
    const { name } = createdTenant.parse(await res.json());
    return name.slice(name.lastIndexOf('/') + 1);
  }

  async ensureClientAdmin(idpTenantId: string, tenantId: string, email: string): Promise<void> {
    const auth = this.tenant(idpTenantId);
    const existing = await auth.getUserByEmail(email).catch((e: { code?: string }) => {
      if (e.code === 'auth/user-not-found') return null;
      throw e;
    });
    const user = existing ?? (await auth.createUser({ email }));
    if (user.disabled) await auth.updateUser(user.uid, { disabled: false });
    await auth.setCustomUserClaims(user.uid, { role: 'client_admin', brujula_tenant_id: tenantId });
  }

  async revokeAll(idpTenantId: string): Promise<number> {
    const auth = this.tenant(idpTenantId);
    let count = 0;
    let page: string | undefined;
    do {
      const res = await auth.listUsers(500, page);
      for (const u of res.users) {
        await auth.updateUser(u.uid, { disabled: true });
        await auth.revokeRefreshTokens(u.uid);
        count++;
      }
      page = res.pageToken;
    } while (page);
    return count;
  }

  async deleteIdpTenant(idpTenantId: string): Promise<void> {
    await this.auth.tenantManager().deleteTenant(idpTenantId).catch((e: { code?: string }) => {
      if (e.code !== 'auth/tenant-not-found') throw e;
    });
  }
}
