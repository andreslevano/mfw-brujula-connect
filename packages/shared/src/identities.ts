import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Db } from './db.js';
import { customerIdSchema, customerRoleSchema, LEVELS, tenantIdSchema } from './domain.js';

/**
 * Un email, una identidad (ADR 0028): cada email tiene cuenta en un único sitio, sea la plataforma, un cliente
 * o el portal de un cliente final. `identities/{hash}` lo reserva antes de crear la cuenta, y así no se invita
 * ni se da de alta a un email que ya tiene acceso en otro sitio.
 *
 * El id es un hash con prefijo propio: la colección no guarda emails.
 */
export const normalizeEmail = (email: string): string => email.trim().toLowerCase();
export const identityKey = (email: string): string =>
  createHash('sha256').update(`brujula-identidad:${normalizeEmail(email)}`).digest('hex');

export const identitySchema = z.object({
  level: z.enum(LEVELS),
  customer_id: customerIdSchema.nullable(),
  tenant_id: tenantIdSchema.nullable(),
  created_at: z.string(),
});
export type Identity = z.infer<typeof identitySchema>;
export type Place = { level: 'plataforma' } | { level: 'cliente'; customerId: string } | { level: 'portal'; customerId: string; tenantId: string };

const toDoc = (p: Place, now: string): Identity => ({
  level: p.level,
  customer_id: p.level === 'plataforma' ? null : p.customerId,
  tenant_id: p.level === 'portal' ? p.tenantId : null,
  created_at: now,
});
const same = (a: Identity, b: Identity): boolean => a.level === b.level && a.customer_id === b.customer_id && a.tenant_id === b.tenant_id;

function ref(db: Db, email: string) {
  return db.fs.collection('identities').doc(identityKey(email));
}

export async function identityOf(db: Db, email: string): Promise<Identity | null> {
  const parsed = identitySchema.safeParse((await ref(db, email).get()).data());
  return parsed.success ? parsed.data : null;
}

/**
 * Reserva el email para un sitio. `nueva` si no tenía identidad, `misma` si ya era de ese sitio y `ocupada` si es
 * de otro: entonces no se crea nada.
 */
export async function reserveIdentity(db: Db, email: string, place: Place, now = new Date()): Promise<'nueva' | 'misma' | 'ocupada'> {
  const r = ref(db, email);
  const wanted = toDoc(place, now.toISOString());
  return db.fs.runTransaction(async (tx) => {
    const current = identitySchema.safeParse((await tx.get(r)).data());
    if (current.success) return same(current.data, wanted) ? 'misma' : 'ocupada';
    tx.set(r, wanted);
    return 'nueva';
  });
}

/** Solo si la identidad es de ese sitio: nunca libera la de otro. */
export async function releaseIdentity(db: Db, email: string, place: Place): Promise<void> {
  const r = ref(db, email);
  await db.fs.runTransaction(async (tx) => {
    const current = identitySchema.safeParse((await tx.get(r)).data());
    if (current.success && same(current.data, toDoc(place, current.data.created_at))) tx.delete(r);
  });
}

/** Miembros de un cliente (`customers/{id}/members/{uid}`): para listar, auditar y retirar sin recorrer Identity Platform. */
export const memberSchema = z.object({
  email: z.email().max(254),
  role: customerRoleSchema,
  via: z.enum(['invitacion', 'bootstrap', 'dominio']),
  /** `sin_acceso`: entró por un dominio que se ha retirado; espera a que un administrador decida (§4.4). */
  status: z.enum(['activo', 'retirado', 'sin_acceso']),
  /** Dominio por el que entró, si fue por dominio. */
  domain: z.string().nullable().default(null),
  joined_at: z.string(),
  updated_at: z.string(),
  updated_by: z.string(),
});
export type Member = z.infer<typeof memberSchema>;

export function membersOf(db: Db, customerId: string) {
  return db.fs.collection(`customers/${customerIdSchema.parse(customerId)}/members`);
}

export async function listMembers(db: Db, customerId: string): Promise<(Member & { uid: string })[]> {
  const snap = await membersOf(db, customerId).get();
  return snap.docs
    .flatMap((d) => {
      const m = memberSchema.safeParse(d.data());
      return m.success ? [{ ...m.data, uid: d.id }] : [];
    })
    .sort((a, b) => a.email.localeCompare(b.email));
}
