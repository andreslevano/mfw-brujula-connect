import {
  identityOf,
  IdpAdmin,
  migrateToCustomers,
  MFW_CUSTOMER_ID,
  PLATFORM_ROLES,
  reserveIdentity,
  tenantConfig,
  type Db,
} from '@brujula/shared';
import type { Auth } from 'firebase-admin/auth';

export interface BootstrapOptions {
  ownerEmail: string;
  /** Solo con la marca explícita del workflow (C15): borrar no se puede deshacer. */
  deleteLegacy: boolean;
  log: (line: string) => void;
}

export interface BootstrapReport {
  totp: 'activado' | 'no_disponible';
  customer: 'creado' | 'ya_existia';
  backfilled: number;
  customerTenant: 'creado' | 'recuperado' | 'ya_existia';
  owner: 'creada' | 'ya_existia';
  legacy: number;
  legacyDeleted: number;
}

/**
 * Arranque de la plataforma (ADR 0032, C14 y C15). Idempotente: una segunda pasada no cambia nada.
 *
 * 1. TOTP como segundo factor en el nivel de proyecto.
 * 2. El cliente MobilityForWork y su `customer_id` en los documentos que no lo tienen (ADR 0026).
 * 3. El tenant de Identity Platform de MobilityForWork, buscándolo antes por nombre por si una pasada anterior se
 *    cortó entre crearlo y guardarlo.
 * 4. La cuenta `platform_owner` en el nivel de proyecto, con su identidad.
 * 5. Las cuentas antiguas del nivel de proyecto (sin rol de plataforma): las cuenta y, solo con la marca, las borra.
 *
 * El registro solo lleva resultados y recuentos: ni emails ni uids.
 */
export async function bootstrapPlatform(db: Db, auth: Auth, idp: IdpAdmin, opts: BootstrapOptions): Promise<BootstrapReport> {
  const { log } = opts;
  const totp = (await idp.enableTotp()) ? 'activado' : 'no_disponible';
  log(`TOTP en el proyecto: ${totp === 'activado' ? 'activado' : 'no disponible en el emulador'}`);

  const migrated = await migrateToCustomers(db);
  const backfilled = Object.values(migrated.backfilled).reduce((a, b) => a + b, 0);
  log(`cliente MobilityForWork: ${migrated.created ? 'creado' : 'ya existía'}; documentos completados: ${backfilled}`);

  const ref = db.customer(MFW_CUSTOMER_ID);
  const customer = (await ref.get()).data();
  if (!customer) throw new Error('El cliente MobilityForWork no existe tras la migración');
  let customerTenant: BootstrapReport['customerTenant'] = 'ya_existia';
  if (!customer.idp_tenant_id) {
    const config = tenantConfig('c', customer.slug);
    const found = await idp.findTenant(config.displayName);
    const id = found ?? (await idp.createTenant(config));
    await ref.update({ idp_tenant_id: id, updated_at: new Date().toISOString() });
    customerTenant = found ? 'recuperado' : 'creado';
  }
  log(`tenant de acceso de MobilityForWork: ${{ creado: 'creado', recuperado: 'recuperado', ya_existia: 'ya existía' }[customerTenant]}`);

  const email = opts.ownerEmail.trim().toLowerCase();
  const identity = await identityOf(db, email);
  if (identity && identity.level !== 'plataforma') {
    throw new Error('El email del propietario ya tiene acceso como cliente o portal: una persona, una identidad. No se ha creado nada.');
  }
  const existing = await auth.getUserByEmail(email).catch((e: { code?: string }) => {
    if (e.code === 'auth/user-not-found') return null;
    throw e;
  });
  const user = existing ?? (await auth.createUser({ email }));
  const hadRole = existing?.customClaims?.role === 'platform_owner';
  if (!hadRole) {
    await auth.setCustomUserClaims(user.uid, { role: 'platform_owner' });
    await auth.revokeRefreshTokens(user.uid);
  }
  if (user.disabled) await auth.updateUser(user.uid, { disabled: false });
  await reserveIdentity(db, email, { level: 'plataforma' });
  const owner = existing && hadRole ? 'ya_existia' : 'creada';
  log(`cuenta platform_owner: ${owner === 'creada' ? 'creada' : 'ya existía'}`);

  // Cuentas del nivel de proyecto sin rol de plataforma: las de antes de la v1.5 (mfw_*, pending).
  const legacy: string[] = [];
  let page: string | undefined;
  do {
    const res = await auth.listUsers(1000, page);
    for (const u of res.users) {
      if (!(PLATFORM_ROLES as readonly unknown[]).includes(u.customClaims?.role)) legacy.push(u.uid);
    }
    page = res.pageToken;
  } while (page);
  log(`cuentas antiguas en el nivel de proyecto: ${legacy.length}`);

  let legacyDeleted = 0;
  if (opts.deleteLegacy && legacy.length) {
    for (let i = 0; i < legacy.length; i += 1000) {
      const r = await auth.deleteUsers(legacy.slice(i, i + 1000));
      legacyDeleted += r.successCount;
    }
    log(`cuentas antiguas borradas: ${legacyDeleted}`);
  } else if (legacy.length) {
    log('no se ha borrado ninguna: para borrarlas, vuelve a lanzarlo con borrar_cuentas_antiguas');
  }
  return { totp, customer: migrated.created ? 'creado' : 'ya_existia', backfilled, customerTenant, owner, legacy: legacy.length, legacyDeleted };
}
