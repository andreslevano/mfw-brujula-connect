import type { Metadata } from 'next';
import Link from 'next/link';
import { LockupHorizontal } from '@/components/brand/lockup';
import { buttonClass } from '@/components/ui';
import { ROLE_LABEL } from '@/lib/permissions';
import { isDemo, services } from '@/lib/server';
import { COPY, langOf, SITE_PATH } from '@/lib/site-copy';
import type { Role } from '@brujula/shared/domain';
import { EmailLinkForm } from './email-link-form';

export const metadata: Metadata = { title: 'Entrar' };
export const dynamic = 'force-dynamic';

interface DemoUser { uid: string; idp: string; label: string; detail: string }

/** Solo local: las cuentas del seed en los tres niveles (plataforma, clientes y portales de cliente final). */
async function demoUsers(): Promise<DemoUser[]> {
  const { auth, db } = services();
  const label = (role: unknown): string => ROLE_LABEL[role as Role] ?? 'Sin rol';
  const platform = (await auth.listUsers(20)).users.map((u) => ({ uid: u.uid, idp: '', label: label(u.customClaims?.role), detail: u.email ?? '' }));
  const customers = await Promise.all(
    (await db.customers.limit(10).get()).docs.map(async (d) => {
      const c = d.data();
      if (!c.idp_tenant_id) return [];
      return (await auth.tenantManager().authForTenant(c.idp_tenant_id).listUsers(10)).users
        .filter((u) => !u.disabled)
        .map((u) => ({ uid: u.uid, idp: c.idp_tenant_id as string, label: `${label(u.customClaims?.role)} · ${c.name}`, detail: u.email ?? '' }));
    }),
  );
  const clients = await Promise.all(
    (await db.tenants.orderBy('name').limit(10).get()).docs.map(async (d) => {
      const t = d.data();
      if (!t.idp_tenant_id) return [];
      return (await auth.tenantManager().authForTenant(t.idp_tenant_id).listUsers(5)).users
        .filter((u) => !u.disabled)
        .map((u) => ({ uid: u.uid, idp: t.idp_tenant_id as string, label: `Portal de ${t.name}`, detail: u.email ?? '' }));
    }),
  );
  return [...platform, ...customers.flat(), ...clients.flat()];
}

/**
 * - `?cliente=<tenant>`: portal de un cliente final (llega en su invitación).
 * - `?t=<tenant>`: tenant de un cliente; llega en el enlace que envía `/api/acceso` o tras aceptar una invitación.
 * - Sin nada: el servidor decide a qué tenant va el enlace.
 */
export default async function Login({ searchParams }: { searchParams: { cliente?: string; t?: string; error?: string; lang?: string } }) {
  const lang = langOf(searchParams.lang);
  const t = COPY[lang].login;
  const users = isDemo() ? await demoUsers() : null;
  const tenant = (v: string | undefined): string | null => (/^[\w-]{1,64}$/.test(v ?? '') ? (v as string) : null);
  const portal = tenant(searchParams.cliente);
  const idp = portal ?? tenant(searchParams.t);
  return (
    <main lang={lang} className="mx-auto grid min-h-dvh max-w-md content-center gap-6 px-4 py-10">
      <Link href={SITE_PATH[lang].home} className="self-start rounded-md">
        <LockupHorizontal />
      </Link>
      <h1 className="text-page-title">{portal ? t.portal : t.console}</h1>
      {searchParams.error && <p role="alert" className="text-danger-text">{t.error}</p>}
      {users ? (
        <>
          <p className="text-text-muted">Entorno local: elige con qué usuario de ejemplo quieres entrar.</p>
          <ul className="grid gap-2">
            {users.map((u) => (
              <li key={`${u.idp}${u.uid}`}>
                <form action="/api/session/demo" method="post">
                  <input type="hidden" name="uid" value={u.uid} />
                  <input type="hidden" name="idp" value={u.idp} />
                  <button type="submit" className={`${buttonClass.secondary} w-full !justify-between text-left`}>
                    <span>{u.label}</span>
                    <span className="min-w-0 truncate text-secondary text-text-muted">{u.detail}</span>
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <EmailLinkForm idpTenantId={idp} sendFromServer={!portal} lang={lang} t={t.form} />
      )}
      {!portal && (
        <p className="text-text-muted">
          {t.noAccount} <Link href={SITE_PATH[lang].access} className="font-semibold text-text underline">{t.access}</Link>
        </p>
      )}
    </main>
  );
}
