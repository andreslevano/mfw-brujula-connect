import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '@brujula/shared';
import { CUSTOMER_ROLES, customerIdSchema } from '@brujula/shared/domain';
import { Timestamp } from 'firebase-admin/firestore';
import { z } from 'zod';

type Firestore = Db['fs'];

/**
 * Invitaciones de un cliente (ADR 0025, generalizada en la 0028). Las crea su `customer_admin`, o la plataforma para
 * el primer administrador. El enlace sirve una vez, durante 72 horas. Aceptarla crea la cuenta en el tenant de
 * Identity Platform del cliente, y para entrar hace falta además el enlace de acceso que llega a ese mismo email:
 * quien tenga el enlace de invitación sin el buzón no entra.
 *
 * Viven en `customers/{id}/invitations/{sha256 del token}`: el token no se guarda. El enlace lleva el cliente delante
 * del token (`/invitacion#cus_x.token`), que no es secreto, para encontrarla sin consultas entre clientes.
 */
export const INVITABLE_ROLES = CUSTOMER_ROLES;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];
export const INVITATION_HOURS = 72;
/** Lo que queda el documento tras caducar, para poder responder quién invitó a quién; luego lo borra el TTL. */
const KEEP_DAYS = 30;

/** 32 bytes aleatorios en base64url: 43 caracteres. */
export const tokenSchema = z.string().regex(/^[\w-]{43}$/);
export const newToken = (): string => randomBytes(32).toString('base64url');
export const invitationId = (token: string): string => createHash('sha256').update(`brujula-invitacion:${token}`).digest('hex');

/** Lo que va detrás de `#` en el enlace. */
export const linkFragment = (customerId: string, token: string): string => `${customerId}.${token}`;
export const fragmentSchema = z
  .string()
  .max(120)
  .transform((s) => {
    const dot = s.lastIndexOf('.');
    return { customerId: s.slice(0, dot), token: s.slice(dot + 1) };
  })
  .pipe(z.object({ customerId: customerIdSchema, token: tokenSchema }));

const iso = z.iso.datetime();
export const invitationSchema = z.object({
  email: z.email().max(254),
  role: z.enum(INVITABLE_ROLES),
  customer_id: customerIdSchema,
  created_by: z.string(),
  created_at: iso,
  expires_at: iso,
  used_at: iso.nullable(),
  revoked_at: iso.nullable(),
  revoked_by: z.string().nullable(),
});
export type Invitation = z.infer<typeof invitationSchema>;
export type InvitationState = 'pendiente' | 'aceptada' | 'revocada' | 'caducada';

export function stateOf(inv: Invitation, now: number): InvitationState {
  if (inv.used_at) return 'aceptada';
  if (inv.revoked_at) return 'revocada';
  return Date.parse(inv.expires_at) <= now ? 'caducada' : 'pendiente';
}

export class Invitations {
  private readonly customerId: string;
  constructor(
    private readonly fs: Firestore,
    customerId: string,
    private readonly now: () => number = Date.now,
  ) {
    this.customerId = customerIdSchema.parse(customerId);
  }

  private get col() {
    return this.fs.collection(`customers/${this.customerId}/invitations`);
  }
  private ref(id: string) {
    return this.col.doc(z.string().regex(/^[0-9a-f]{64}$/).parse(id));
  }

  /** Devuelve el token una sola vez: no se puede volver a consultar. */
  async create(input: { email: string; role: InvitableRole; actor: string }): Promise<{ id: string; token: string; invitation: Invitation }> {
    const token = newToken();
    const id = invitationId(token);
    const now = this.now();
    const invitation = invitationSchema.parse({
      email: input.email.trim().toLowerCase(),
      role: input.role,
      customer_id: this.customerId,
      created_by: input.actor,
      created_at: new Date(now).toISOString(),
      expires_at: new Date(now + INVITATION_HOURS * 3_600_000).toISOString(),
      used_at: null,
      revoked_at: null,
      revoked_by: null,
    });
    await this.ref(id).create({ ...invitation, purge_at: Timestamp.fromMillis(now + (INVITATION_HOURS * 3_600_000) + KEEP_DAYS * 86_400_000) });
    return { id, token, invitation };
  }

  /** Las últimas, de cualquier estado. La colección es pequeña: se filtra aquí. */
  async list(limit = 50): Promise<(Invitation & { id: string; state: InvitationState })[]> {
    const snap = await this.col.orderBy('created_at', 'desc').limit(limit).get();
    const now = this.now();
    return snap.docs.flatMap((d) => {
      const inv = invitationSchema.safeParse(d.data());
      return inv.success ? [{ ...inv.data, id: d.id, state: stateOf(inv.data, now) }] : [];
    });
  }

  /** Solo una pendiente; una aceptada no se toca. */
  async revoke(id: string, actor: string): Promise<boolean> {
    const ref = this.ref(id);
    return this.fs.runTransaction(async (tx) => {
      const inv = invitationSchema.safeParse((await tx.get(ref)).data());
      if (!inv.success || stateOf(inv.data, this.now()) !== 'pendiente') return false;
      tx.update(ref, { revoked_at: new Date(this.now()).toISOString(), revoked_by: actor });
      return true;
    });
  }

  /**
   * La marca como usada y la devuelve. `null` si no existe, ya se usó, se revocó o caducó: quien llama da la misma
   * respuesta en los cuatro casos.
   */
  async claim(token: string): Promise<{ id: string; invitation: Invitation } | null> {
    if (!tokenSchema.safeParse(token).success) return null;
    const id = invitationId(token);
    const ref = this.ref(id);
    return this.fs.runTransaction(async (tx) => {
      const inv = invitationSchema.safeParse((await tx.get(ref)).data());
      if (!inv.success || inv.data.customer_id !== this.customerId || stateOf(inv.data, this.now()) !== 'pendiente') return null;
      tx.update(ref, { used_at: new Date(this.now()).toISOString() });
      return { id, invitation: inv.data };
    });
  }

  /** Si la cuenta no se pudo crear tras marcarla, vuelve a dejarla pendiente. */
  async release(id: string): Promise<void> {
    await this.ref(id).update({ used_at: null });
  }
}
