import { BrujulaError, IdpAdmin, tenantConfig } from '@brujula/shared';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type TenantAwareAuth } from 'firebase-admin/auth';

/** Identidad del portal: un tenant de Identity Platform por cliente final y un `end_client_admin` sin contraseña. */
export interface IdentityService {
  createIdpTenant(displayName: string): Promise<string>;
  /** Crea o reactiva al administrador. Entra con un enlace de un solo uso por email (regla 9). */
  ensureClientAdmin(idpTenantId: string, tenantId: string, email: string): Promise<void>;
  /** Desactiva a los usuarios y revoca sus refresh tokens: las sesiones abiertas dejan de valer. */
  revokeAll(idpTenantId: string): Promise<number>;
  deleteIdpTenant(idpTenantId: string): Promise<void>;
}

/** Tenant del portal de un cliente final: el mismo molde que los de cliente (ver `tenantConfig`). */
export const clientTenantConfig = (displayName: string) => tenantConfig('t', displayName);

export class FirebaseIdentityService implements IdentityService {
  private readonly auth;
  private readonly idp: IdpAdmin;
  constructor(project: string) {
    this.idp = new IdpAdmin(project);
    const app = getApps()[0] ?? initializeApp({ projectId: project });
    this.auth = getAuth(app);
  }
  private tenant(id: string): TenantAwareAuth {
    return this.auth.tenantManager().authForTenant(id);
  }

  async createIdpTenant(displayName: string): Promise<string> {
    return this.idp.createTenant(clientTenantConfig(displayName)).catch((e: unknown) => {
      if (e instanceof BrujulaError) throw new BrujulaError('idp_tenant_failed', e.message, { retryable: e.retryable });
      throw e;
    });
  }

  async ensureClientAdmin(idpTenantId: string, tenantId: string, email: string): Promise<void> {
    const auth = this.tenant(idpTenantId);
    const existing = await auth.getUserByEmail(email).catch((e: { code?: string }) => {
      if (e.code === 'auth/user-not-found') return null;
      throw e;
    });
    const user = existing ?? (await auth.createUser({ email }));
    if (user.disabled) await auth.updateUser(user.uid, { disabled: false });
    await auth.setCustomUserClaims(user.uid, { role: 'end_client_admin', brujula_tenant_id: tenantId });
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
