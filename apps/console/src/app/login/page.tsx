import type { Metadata } from 'next';
import Link from 'next/link';
import { Logo } from '@/components/brand/Logo';
import { buttonClass } from '@/components/ui';
import { ROLE_LABEL } from '@/lib/permissions';
import { isDemo, services } from '@/lib/server';
import { COPY, langOf, SITE_PATH } from '@/lib/site-copy';
import type { Role } from '@brujula/shared/domain';
import { EmailLinkForm } from './email-link-form';

export const metadata: Metadata = { title: 'Entrar' };
export const dynamic = 'force-dynamic';

interface DemoUser { uid: string; idp: string; label: string; detail: string }

async function demoUsers(): Promise<DemoUser[]> {
  const { auth, db } = services();
  const staff = (await auth.listUsers(20)).users.map((u) => ({
    uid: u.uid, idp: '', label: ROLE_LABEL[u.customClaims?.role as Role] ?? 'Sin rol', detail: u.email ?? '',
  }));
  const clients = await Promise.all(
    (await db.tenants.orderBy('name').limit(10).get()).docs.map(async (d) => {
      const t = d.data();
      if (!t.idp_tenant_id) return [];
      return (await auth.tenantManager().authForTenant(t.idp_tenant_id).listUsers(5)).users
        .filter((u) => !u.disabled)
        .map((u) => ({ uid: u.uid, idp: t.idp_tenant_id as string, label: `Portal de ${t.name}`, detail: u.email ?? '' }));
    }),
  );
  return [...staff, ...clients.flat()];
}

/** `?cliente=<id de Identity Platform>` llega en el enlace de invitación del portal. */
export default async function Login({ searchParams }: { searchParams: { cliente?: string; error?: string; lang?: string } }) {
  const lang = langOf(searchParams.lang);
  const t = COPY[lang].login;
  const users = isDemo() ? await demoUsers() : null;
  const idp = /^[\w-]{1,64}$/.test(searchParams.cliente ?? '') ? (searchParams.cliente as string) : null;
  return (
    <main lang={lang} className="mx-auto grid min-h-dvh max-w-md content-center gap-6 px-4 py-10">
      <Link href={SITE_PATH[lang].home} className="flex items-center gap-3 self-start rounded-lg bg-nav px-4 py-3 text-nav-active">
        <Logo /> <span className="font-display font-bold">Brújula Connect</span>
      </Link>
      <h1 className="text-h1">{idp ? t.portal : t.console}</h1>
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
                    <span className="min-w-0 truncate text-caption text-text-muted">{u.detail}</span>
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <EmailLinkForm idpTenantId={idp} lang={lang} t={t.form} />
      )}
      {!idp && (
        <p className="text-text-muted">
          {t.noAccount} <Link href={SITE_PATH[lang].signup} className="font-semibold text-text underline">{t.signup}</Link>
        </p>
      )}
    </main>
  );
}
