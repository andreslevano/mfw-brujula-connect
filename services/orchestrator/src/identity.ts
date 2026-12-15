import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type TenantAwareAuth } from 'firebase-admin/auth';

/** Identidad del portal: un tenant de Identity Platform por cliente y un `client_admin` sin contraseña. */
export interface IdentityService {
  createIdpTenant(displayName: string): Promise<string>;
  /** Crea o reactiva al administrador. Entra con un enlace de un solo uso por email (regla 9). */
  ensureClientAdmin(idpTenantId: string, tenantId: string, email: string): Promise<void>;
  /** Desactiva a los usuarios y revoca sus refresh tokens: las sesiones abiertas dejan de valer. */
  revokeAll(idpTenantId: string): Promise<number>;
  deleteIdpTenant(idpTenantId: string): Promise<void>;
}

export class FirebaseIdentityService implements IdentityService {
  private readonly auth;
  constructor(project: string) {
    const app = getApps()[0] ?? initializeApp({ projectId: project });
    this.auth = getAuth(app);
  }
  private tenant(id: string): TenantAwareAuth {
    return this.auth.tenantManager().authForTenant(id);
  }

  async createIdpTenant(displayName: string): Promise<string> {
    const t = await this.auth.tenantManager().createTenant({
      // Identity Platform solo admite 4–20 caracteres, letras, números y guiones, empezando por letra.
      displayName: `t-${displayName.replace(/^tn_/, '').replace(/[^a-z0-9-]/g, '')}`.slice(0, 20).replace(/-+$/, ''),
      emailSignInConfig: { enabled: true, passwordRequired: false },
    });
    return t.tenantId;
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
