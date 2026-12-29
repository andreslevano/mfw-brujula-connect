import { BrujulaError, releaseIdentity, reserveIdentity } from '@brujula/shared';
import type { Auth, UserRecord } from 'firebase-admin/auth';
import type { Db } from '@brujula/shared';

/**
 * Equipo de la plataforma (diseño §4, plan PR 12): `platform_support` ve lo mismo que el propietario, en solo lectura
 * y sin ciclo del cliente. Son cuentas del nivel de proyecto, como la del propietario: entran por `/login` con su
 * enlace. Solo el propietario añade y retira, y nunca toca una cuenta que no sea de soporte.
 */
export interface TeamMember { uid: string; email: string; role: 'platform_owner' | 'platform_support'; createdAt: string | null; lastSignIn: string | null }

const roleOf = (u: UserRecord): string | undefined => u.customClaims?.role as string | undefined;

export async function listPlatformTeam(auth: Auth): Promise<TeamMember[]> {
  const out: TeamMember[] = [];
  let token: string | undefined;
  do {
    const page = await auth.listUsers(1000, token);
    for (const u of page.users) {
      const role = roleOf(u);
      if ((role === 'platform_owner' || role === 'platform_support') && u.email && !u.disabled) {
        out.push({ uid: u.uid, email: u.email, role, createdAt: u.metadata.creationTime ? new Date(u.metadata.creationTime).toISOString() : null, lastSignIn: u.metadata.lastSignInTime ? new Date(u.metadata.lastSignInTime).toISOString() : null });
      }
    }
    token = page.pageToken;
  } while (token);
  return out.sort((a, b) => (a.role === b.role ? a.email.localeCompare(b.email) : a.role === 'platform_owner' ? -1 : 1));
}

const conflict = (code: string, message: string) => new BrujulaError(code, message, { status: 409 });

export async function addSupport(db: Db, auth: Auth, rawEmail: string): Promise<'creada' | 'ya_era'> {
  const email = rawEmail.trim().toLowerCase();
  const existing = await auth.getUserByEmail(email).catch((e: { code?: string }) => {
    if (e.code === 'auth/user-not-found') return null;
    throw e;
  });
  const role = existing ? roleOf(existing) : undefined;
  if (role === 'platform_support' && !existing?.disabled) return 'ya_era';
  if (role) throw conflict('otro_rol', 'Ese email ya tiene otro papel en la plataforma.');
  // Una persona, una identidad: si ya entra como cliente o por un portal, no se le da también la plataforma.
  const reserved = await reserveIdentity(db, email, { level: 'plataforma' });
  if (reserved === 'ocupada') {
    throw conflict('ya_tiene_cuenta', 'Ese email ya tiene acceso como cliente o por un portal: una persona, una identidad.');
  }
  try {
    const user = existing ?? (await auth.createUser({ email }));
    await auth.setCustomUserClaims(user.uid, { role: 'platform_support' });
    if (user.disabled) await auth.updateUser(user.uid, { disabled: false });
    await auth.revokeRefreshTokens(user.uid);
    return 'creada';
  } catch (err) {
    // Si la cuenta no llega a crearse, el email no se queda reservado.
    if (reserved === 'nueva' && !existing) await releaseIdentity(db, email, { level: 'plataforma' });
    throw err;
  }
}

export async function removeSupport(db: Db, auth: Auth, uid: string): Promise<string> {
  const user = await auth.getUser(uid).catch(() => null);
  if (!user || roleOf(user) !== 'platform_support') throw new BrujulaError('no_es_soporte', 'Esa cuenta no es de soporte.', { status: 404 });
  await auth.revokeRefreshTokens(uid);
  await auth.deleteUser(uid);
  if (user.email) await releaseIdentity(db, user.email, { level: 'plataforma' });
  return user.email ?? uid;
}
