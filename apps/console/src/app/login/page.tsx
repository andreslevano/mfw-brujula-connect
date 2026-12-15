import type { Metadata } from 'next';
import { Logo } from '@/components/brand/Logo';
import { buttonClass } from '@/components/ui';
import { ROLE_LABEL } from '@/lib/permissions';
import { isDemo, services } from '@/lib/server';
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
export default async function Login({ searchParams }: { searchParams: { cliente?: string; error?: string } }) {
  const users = isDemo() ? await demoUsers() : null;
  const idp = /^[\w-]{1,64}$/.test(searchParams.cliente ?? '') ? (searchParams.cliente as string) : null;
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-6 px-4 py-10">
      <div className="flex items-center gap-3 self-start rounded-lg bg-nav px-4 py-3 text-nav-active">
        <Logo /> <span className="font-display font-bold">Brújula Connect</span>
      </div>
      <h1 className="text-h1">{idp ? 'Entra en tu portal' : 'Entra en la consola'}</h1>
      {searchParams.error && <p role="alert" className="text-danger-text">No se ha podido abrir la sesión. Pide un enlace nuevo.</p>}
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
        <EmailLinkForm idpTenantId={idp} config={{ apiKey: process.env.FIREBASE_WEB_API_KEY ?? '', authDomain: process.env.FIREBASE_AUTH_DOMAIN ?? '', projectId: process.env.GOOGLE_CLOUD_PROJECT ?? '' }} />
      )}
    </main>
  );
}
