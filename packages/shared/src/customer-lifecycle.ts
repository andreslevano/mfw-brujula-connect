import type { Db } from './db.js';
import { BrujulaError } from './errors.js';
import { tenantConfig, type IdpAdmin } from './idp.js';

/**
 * Ciclo de vida de un cliente desde la plataforma (plan, PR 3): alta, acceso y suspensión. Lo usa la consola de
 * plataforma; el bootstrap sigue con MobilityForWork, que ya existe.
 *
 * El slug da el `customer_id` (`cus_{slug}`) y el nombre del tenant de Identity Platform (`c-{slug}`). Identity
 * Platform admite nombres de 20 caracteres como mucho, así que el slug de un cliente nuevo tiene 18 como mucho: dos
 * clientes nunca comparten tenant por un nombre recortado.
 */
export const NEW_SLUG_MAX = 18;

export function slugFromName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, NEW_SLUG_MAX)
    .replace(/-+$/, '');
}

const SLUG = new RegExp(`^[a-z][a-z0-9-]{1,${NEW_SLUG_MAX - 1}}$`);

export function validNewSlug(slug: string): boolean {
  return SLUG.test(slug) && !slug.endsWith('-') && !slug.includes('--');
}

export type CreateResult = { customerId: string; access: 'configurado' | 'pendiente' };

/**
 * Da de alta un cliente y su tenant de acceso. Si el tenant falla, el cliente queda creado y «sin acceso
 * configurado», y `ensureAccess` lo completa después: nunca se pierde el alta a medias.
 */
export async function createCustomer(db: Db, idp: IdpAdmin, input: { name: string; slug: string }): Promise<CreateResult> {
  const name = input.name.trim();
  if (!name || name.length > 200) throw new BrujulaError('nombre_no_valido', 'El nombre debe tener entre 1 y 200 caracteres.', { status: 400 });
  if (!validNewSlug(input.slug)) {
    throw new BrujulaError('slug_no_valido', `El identificador lleva de 2 a ${NEW_SLUG_MAX} letras minúsculas, números o guiones, y empieza por letra.`, { status: 400 });
  }
  const customerId = `cus_${input.slug}`;
  const now = new Date().toISOString();
  try {
    await db.customer(customerId).create({
      name, slug: input.slug, status: 'activo', idp_tenant_id: null, provisioning: false, invite_scope: 'cualquiera', auto_join: false, created_at: now, updated_at: now,
    });
  } catch (err) {
    if ((err as { code?: number }).code === 6) throw new BrujulaError('ya_existe', 'Ya hay un cliente con ese identificador. Elige otro.', { status: 409 });
    throw err;
  }
  try {
    await ensureAccess(db, idp, customerId);
    return { customerId, access: 'configurado' };
  } catch {
    return { customerId, access: 'pendiente' };
  }
}

/**
 * Crea el tenant de acceso de un cliente que no lo tiene, o recupera el que se creó si una pasada anterior se cortó
 * antes de guardarlo. Nunca reutiliza el tenant de otro cliente.
 */
export async function ensureAccess(db: Db, idp: IdpAdmin, customerId: string): Promise<'creado' | 'recuperado' | 'ya_existia'> {
  const ref = db.customer(customerId);
  const customer = (await ref.get()).data();
  if (!customer) throw new BrujulaError('no_existe', 'Ese cliente no existe.', { status: 404 });
  if (customer.idp_tenant_id) return 'ya_existia';
  const config = tenantConfig('c', customer.slug);
  const found = await idp.findTenant(config.displayName);
  if (found) {
    const owners = await db.customers.where('idp_tenant_id', '==', found).limit(1).get();
    if (!owners.empty) throw new BrujulaError('tenant_ajeno', 'El tenant de acceso con ese nombre ya es de otro cliente.', { status: 409 });
  }
  const id = found ?? (await idp.createTenant(config));
  await ref.update({ idp_tenant_id: id, updated_at: new Date().toISOString() });
  return found ? 'recuperado' : 'creado';
}

/**
 * Suspender corta las sesiones de consola y portal del cliente en su siguiente petición (la sesión comprueba el estado
 * en cada una). No borra nada: reactivar lo deja como estaba.
 */
export async function setCustomerStatus(db: Db, customerId: string, status: 'activo' | 'suspendido'): Promise<boolean> {
  const ref = db.customer(customerId);
  const customer = (await ref.get()).data();
  if (!customer) throw new BrujulaError('no_existe', 'Ese cliente no existe.', { status: 404 });
  if (customer.status === status) return false;
  await ref.update({ status, updated_at: new Date().toISOString() });
  return true;
}
