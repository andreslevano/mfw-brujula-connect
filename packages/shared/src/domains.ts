import { randomBytes } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import { z } from 'zod';
import type { Db } from './db.js';
import { customerIdSchema } from './domain.js';
import { BrujulaError } from './errors.js';
import { membersOf, normalizeEmail, releaseIdentity, reserveIdentity, type Member } from './identities.js';

/**
 * Entrada por dominio (§4.4, ADR 0029). La plataforma añade un dominio a un cliente y el cliente lo demuestra con un
 * registro TXT. Con el dominio verificado y la entrada automática activada, quien tenga email de ese dominio puede
 * pedir acceso: la cuenta se crea sin rol y solo recibe `customer_viewer` al abrir su primera sesión, con el email
 * demostrado y el dominio todavía verificado. Lo que no se demuestra en 24 horas se borra.
 *
 * `domains/{dominio}`: el id es el propio dominio, así un dominio solo puede ser de un cliente.
 * `pending_joins/{uid}`: cuentas creadas por dominio que aún no han entrado.
 */

/** Correo gratuito: nunca es el dominio de una empresa, aunque alguien consiguiera un TXT. */
const FREE_MAIL = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'outlook.es', 'hotmail.com', 'hotmail.es', 'live.com', 'msn.com', 'yahoo.com', 'yahoo.es',
  'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'gmx.es', 'gmx.de', 'mail.com', 'zoho.com', 'yandex.com',
]);

export const domainNameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, 'Escribe solo el dominio, como empresa.com')
  .refine((d) => !FREE_MAIL.has(d), 'Un dominio de correo gratuito no puede ser de un cliente');

export const DOMAIN_STATUSES = ['pendiente', 'verificado', 'suspendido'] as const;
export const domainSchema = z.object({
  customer_id: customerIdSchema,
  domain: z.string(),
  /** No es secreto: va en un registro público. Solo demuestra que quien lo pone controla el dominio. */
  token: z.string().regex(/^[0-9a-f]{32}$/),
  status: z.enum(DOMAIN_STATUSES),
  added_by: z.string(),
  added_at: z.string(),
  verified_at: z.string().nullable(),
  checked_at: z.string().nullable(),
  last_check: z.enum(['ok', 'sin_registro', 'error_dns']).nullable(),
});
export type CustomerDomain = z.infer<typeof domainSchema>;

export const pendingJoinSchema = z.object({ customer_id: customerIdSchema, domain: z.string(), email: z.email(), created_at: z.string() });

export const txtValue = (token: string): string => `brujula-verificacion=${token}`;
export const emailDomain = (email: string): string => normalizeEmail(email).split('@')[1] ?? '';

/** Registros TXT de un nombre, con cada registro unido si llega troceado. */
export interface TxtResolver {
  txt(name: string): Promise<string[]>;
}

export class DnsTxtResolver implements TxtResolver {
  async txt(name: string): Promise<string[]> {
    const r = new Resolver({ timeout: 5_000, tries: 2 });
    return (await r.resolveTxt(name)).map((chunks) => chunks.join(''));
  }
}

/** Solo en local y en los tests: `local_dns/{dominio}` hace de DNS. */
export class FirestoreTxtResolver implements TxtResolver {
  constructor(private readonly db: Db) {}
  async txt(name: string): Promise<string[]> {
    const d = (await this.db.fs.collection('local_dns').doc(name).get()).data();
    return z.object({ txt: z.array(z.string()) }).safeParse(d).data?.txt ?? [];
  }
}

/** Lo que estas funciones necesitan de Identity Platform, dentro del tenant de un cliente. */
export interface TenantAccounts {
  createUser(idpTenantId: string, email: string): Promise<string>;
  deleteUser(idpTenantId: string, uid: string): Promise<void>;
  emailVerified(idpTenantId: string, uid: string): Promise<boolean | null>;
  setClaims(idpTenantId: string, uid: string, claims: Record<string, unknown> | null): Promise<void>;
  revoke(idpTenantId: string, uid: string): Promise<void>;
}

const domainsCol = (db: Db) => db.fs.collection('domains');
const pendingCol = (db: Db) => db.fs.collection('pending_joins');
const parseDomain = (data: unknown): CustomerDomain | null => domainSchema.safeParse(data).data ?? null;

export async function listDomains(db: Db, customerId: string): Promise<CustomerDomain[]> {
  const snap = await domainsCol(db).where('customer_id', '==', customerIdSchema.parse(customerId)).get();
  return snap.docs.flatMap((d) => parseDomain(d.data()) ?? []).sort((a, b) => a.domain.localeCompare(b.domain));
}

/** Añade un dominio pendiente de verificar. Un dominio solo puede ser de un cliente. */
export async function addDomain(db: Db, customerId: string, raw: string, actor: string, now = new Date()): Promise<CustomerDomain> {
  const domain = domainNameSchema.parse(raw);
  const customer = (await db.customer(customerId).get()).data();
  if (!customer) throw new BrujulaError('no_existe', 'Ese cliente no existe.', { status: 404 });
  const ref = domainsCol(db).doc(domain);
  const doc: CustomerDomain = {
    customer_id: customerId, domain, token: randomBytes(16).toString('hex'), status: 'pendiente',
    added_by: actor, added_at: now.toISOString(), verified_at: null, checked_at: null, last_check: null,
  };
  await db.fs.runTransaction(async (tx) => {
    const current = parseDomain((await tx.get(ref)).data());
    if (current) {
      throw new BrujulaError('dominio_ocupado', current.customer_id === customerId ? 'Ese dominio ya está añadido.' : 'Ese dominio ya es de otro cliente.', { status: 409 });
    }
    tx.set(ref, doc);
  });
  return doc;
}

export type CheckResult = 'ok' | 'sin_registro' | 'error_dns';

async function lookup(resolver: TxtResolver, d: CustomerDomain): Promise<CheckResult> {
  try {
    return (await resolver.txt(d.domain)).some((v) => v.trim() === txtValue(d.token)) ? 'ok' : 'sin_registro';
  } catch (err) {
    // Sin registros TXT el resolutor responde ENODATA o ENOTFOUND: es «no está», no un fallo del DNS.
    const code = (err as { code?: string }).code;
    return code === 'ENODATA' || code === 'ENOTFOUND' ? 'sin_registro' : 'error_dns';
  }
}

/** «Verificar» de la plataforma: con el valor exacto en el TXT, el dominio queda verificado (también si estaba suspendido). */
export async function verifyDomain(db: Db, resolver: TxtResolver, customerId: string, raw: string, now = new Date()): Promise<CheckResult> {
  const ref = domainsCol(db).doc(domainNameSchema.parse(raw));
  const d = parseDomain((await ref.get()).data());
  if (!d || d.customer_id !== customerId) throw new BrujulaError('no_existe', 'Ese dominio no es de este cliente.', { status: 404 });
  const result = await lookup(resolver, d);
  const at = now.toISOString();
  await ref.update(result === 'ok'
    ? { status: 'verificado', verified_at: d.verified_at ?? at, checked_at: at, last_check: result }
    : { checked_at: at, last_check: result });
  return result;
}

/**
 * Comprobación diaria de los verificados. Sin el registro, la entrada por ese dominio se suspende hasta que la
 * plataforma lo verifique otra vez; un fallo del DNS no suspende, se reintenta en la siguiente pasada.
 */
export async function recheckDomains(db: Db, resolver: TxtResolver, now = new Date()): Promise<{ checked: number; suspended: CustomerDomain[] }> {
  const due = new Date(now.getTime() - 24 * 3_600_000).toISOString();
  const snap = await domainsCol(db).where('status', '==', 'verificado').get();
  const suspended: CustomerDomain[] = [];
  let checked = 0;
  for (const doc of snap.docs) {
    const d = parseDomain(doc.data());
    if (!d || (d.checked_at && d.checked_at > due)) continue;
    checked++;
    const result = await lookup(resolver, d);
    const at = now.toISOString();
    if (result === 'sin_registro') {
      await doc.ref.update({ status: 'suspendido', checked_at: at, last_check: result });
      suspended.push(d);
    } else await doc.ref.update({ checked_at: at, last_check: result });
  }
  return { checked, suspended };
}

/** Dónde puede entrar un email por su dominio: dominio verificado, cliente activo y con la entrada automática activada. */
export async function joinableCustomer(db: Db, email: string): Promise<{ customerId: string; idpTenantId: string; domain: string } | null> {
  const domain = emailDomain(email);
  if (!domainNameSchema.safeParse(domain).success) return null;
  const d = parseDomain((await domainsCol(db).doc(domain).get()).data());
  if (!d || d.status !== 'verificado') return null;
  const c = (await db.customer(d.customer_id).get()).data();
  if (!c || c.status !== 'activo' || !c.auto_join || !c.idp_tenant_id) return null;
  return { customerId: d.customer_id, idpTenantId: c.idp_tenant_id, domain };
}

/**
 * Crea la cuenta de quien pide acceso por su dominio: en el tenant del cliente, sin rol. `null` si el email no puede
 * entrar así o ya es de otro sitio. Quien ya tiene identidad no llega aquí: se le envía el enlace sin más.
 */
export async function startDomainJoin(db: Db, accounts: TenantAccounts, email: string, now = new Date()): Promise<{ idpTenantId: string } | null> {
  const target = await joinableCustomer(db, email);
  if (!target) return null;
  const place = { level: 'cliente', customerId: target.customerId } as const;
  if ((await reserveIdentity(db, email, place, now)) !== 'nueva') return null;
  try {
    const uid = await accounts.createUser(target.idpTenantId, normalizeEmail(email));
    await pendingCol(db).doc(uid).set({ customer_id: target.customerId, domain: target.domain, email: normalizeEmail(email), created_at: now.toISOString() });
    return { idpTenantId: target.idpTenantId };
  } catch (err) {
    await releaseIdentity(db, email, place);
    throw err;
  }
}

/**
 * Primera sesión de una cuenta creada por dominio. Solo con el email demostrado (lo da el propio enlace), el
 * dominio todavía verificado y la entrada automática todavía activa se le asigna `customer_viewer`.
 */
export async function completeDomainJoin(
  db: Db, accounts: TenantAccounts,
  input: { uid: string; email: string; emailVerified: boolean; idpTenantId: string }, now = new Date(),
): Promise<{ customerId: string } | null> {
  const ref = pendingCol(db).doc(input.uid);
  const pending = pendingJoinSchema.safeParse((await ref.get()).data()).data;
  if (!pending || !input.emailVerified || emailDomain(input.email) !== pending.domain) return null;
  const target = await joinableCustomer(db, input.email);
  if (!target || target.customerId !== pending.customer_id || target.idpTenantId !== input.idpTenantId) return null;
  const at = now.toISOString();
  const member: Member = {
    email: normalizeEmail(input.email), role: 'customer_viewer', via: 'dominio', status: 'activo', domain: pending.domain,
    joined_at: at, updated_at: at, updated_by: 'entrada por dominio',
  };
  await accounts.setClaims(input.idpTenantId, input.uid, { role: 'customer_viewer', customer_id: pending.customer_id });
  await membersOf(db, pending.customer_id).doc(input.uid).set(member);
  await ref.delete();
  return { customerId: pending.customer_id };
}

/** Cuentas creadas por dominio que en 24 horas no han demostrado el email: se borran y su email queda libre. */
export async function sweepPendingJoins(db: Db, accounts: TenantAccounts, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - 24 * 3_600_000).toISOString();
  const snap = await pendingCol(db).where('created_at', '<', cutoff).get();
  let removed = 0;
  for (const doc of snap.docs) {
    const p = pendingJoinSchema.safeParse(doc.data()).data;
    if (!p) continue;
    const c = (await db.customer(p.customer_id).get()).data();
    if (c?.idp_tenant_id) {
      const verified = await accounts.emailVerified(c.idp_tenant_id, doc.id);
      // Demostró el email pero no llegó a abrir sesión: también se borra, nunca recibió rol.
      if (verified !== null) await accounts.deleteUser(c.idp_tenant_id, doc.id);
    }
    await releaseIdentity(db, p.email, { level: 'cliente', customerId: p.customer_id });
    await doc.ref.delete();
    removed++;
  }
  return removed;
}

/**
 * Retira un dominio. Quienes entraron por él pierden el acceso al momento (sus sesiones se revocan) y quedan
 * «sin acceso» hasta que un administrador del cliente decida. Las cuentas que aún no habían entrado se borran.
 */
export async function removeDomain(db: Db, accounts: TenantAccounts, customerId: string, raw: string): Promise<{ revoked: number }> {
  const domain = domainNameSchema.parse(raw);
  const ref = domainsCol(db).doc(domain);
  const d = parseDomain((await ref.get()).data());
  if (!d || d.customer_id !== customerId) throw new BrujulaError('no_existe', 'Ese dominio no es de este cliente.', { status: 404 });
  await ref.delete();
  const c = (await db.customer(customerId).get()).data();
  let revoked = 0;
  if (c?.idp_tenant_id) {
    const members = await membersOf(db, customerId).where('domain', '==', domain).get();
    for (const m of members.docs) {
      if (m.data().via !== 'dominio' || m.data().status !== 'activo') continue;
      await accounts.setClaims(c.idp_tenant_id, m.id, null);
      await accounts.revoke(c.idp_tenant_id, m.id);
      await m.ref.update({ status: 'sin_acceso', updated_at: new Date().toISOString(), updated_by: 'dominio retirado' });
      revoked++;
    }
    for (const p of (await pendingCol(db).where('domain', '==', domain).get()).docs) {
      const pending = pendingJoinSchema.safeParse(p.data()).data;
      await accounts.deleteUser(c.idp_tenant_id, p.id).catch(() => undefined);
      if (pending) await releaseIdentity(db, pending.email, { level: 'cliente', customerId: customerId });
      await p.ref.delete();
    }
  }
  return { revoked };
}

/** Lo mínimo de `firebase-admin/auth` que hace falta, para no depender de él aquí. */
interface TenantAuthLike {
  createUser(p: { email: string }): Promise<{ uid: string }>;
  deleteUser(uid: string): Promise<void>;
  getUser(uid: string): Promise<{ emailVerified: boolean }>;
  setCustomUserClaims(uid: string, claims: object | null): Promise<void>;
  revokeRefreshTokens(uid: string): Promise<void>;
}
export interface AuthLike {
  tenantManager(): { authForTenant(id: string): TenantAuthLike };
}

/** `TenantAccounts` sobre `firebase-admin`. Un usuario que ya no existe cuenta como hecho al borrarlo. */
export function firebaseTenantAccounts(auth: AuthLike): TenantAccounts {
  const t = (id: string): TenantAuthLike => auth.tenantManager().authForTenant(id);
  const gone = (err: unknown): boolean => (err as { code?: string }).code === 'auth/user-not-found';
  return {
    createUser: async (id, email) => (await t(id).createUser({ email })).uid,
    deleteUser: async (id, uid) => {
      await t(id).deleteUser(uid).catch((err: unknown) => { if (!gone(err)) throw err; });
    },
    emailVerified: async (id, uid) => {
      try {
        return (await t(id).getUser(uid)).emailVerified;
      } catch (err) {
        if (gone(err)) return null;
        throw err;
      }
    },
    setClaims: (id, uid, claims) => t(id).setCustomUserClaims(uid, claims),
    revoke: (id, uid) => t(id).revokeRefreshTokens(uid),
  };
}

export function createTxtResolver(isLocal: boolean, db: Db): TxtResolver {
  return isLocal ? new FirestoreTxtResolver(db) : new DnsTxtResolver();
}
