import type { Role } from '@brujula/shared';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startPlatform, waitFor, type Platform } from './harness.js';

/** Cookies de la petición simulada: lo único de Next que se sustituye. Sesiones, servicios y Firestore son reales. */
const jar = vi.hoisted(() => new Map<string, { value: string; options?: Record<string, unknown> }>());
vi.mock('next/headers', () => ({
  cookies: () => ({
    get: (n: string) => jar.get(n),
    set: (n: string, value: string, options: Record<string, unknown>) => jar.set(n, { value, options }),
    delete: (n: string) => jar.delete(n),
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
// `cache` de React solo existe en componentes de servidor; aquí cada llamada es una petición distinta.
vi.mock('react', () => ({ cache: (fn: unknown) => fn }));

let p: Platform;
let actions: typeof import('../../apps/console/src/lib/actions.js');
let openSession: typeof import('../../apps/console/src/lib/session-cookie.js')['openSession'];
let verifySession: typeof import('../../apps/console/src/lib/session.js')['verifySession'];
const A = 'tn_bodega-uno';
const B = 'tn_bodega-dos';

const form = (o: Record<string, string>): FormData => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const auth = () => getAuth(initializeApp({ projectId: 'demo-brujula' }, `t-${Math.random()}`));

async function idToken(uid: string, idp: string | null): Promise<string> {
  const a = auth();
  const token = await (idp ? a.tenantManager().authForTenant(idp) : a).createCustomToken(uid);
  const res = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token, returnSecureToken: true, ...(idp ? { tenantId: idp } : {}) }),
  });
  return ((await res.json()) as { idToken: string }).idToken;
}
async function staff(role: Role | null): Promise<string> {
  const a = auth();
  const u = await a.createUser({ email: `${role ?? 'nadie'}-${Date.now()}-${Math.random()}@mfw.example` });
  if (role) await a.setCustomUserClaims(u.uid, { role });
  return u.uid;
}
async function client(tenantId: string): Promise<{ uid: string; idp: string }> {
  const idp = (await p.db.tenant(tenantId).get()).data()?.idp_tenant_id as string;
  const { users } = await auth().tenantManager().authForTenant(idp).listUsers(1);
  return { uid: users[0]?.uid as string, idp };
}
const loginStaff = async (role: Role): Promise<void> => void (await openSession(await idToken(await staff(role), null), null));

beforeAll(async () => {
  p = await startPlatform();
  actions = await import('../../apps/console/src/lib/actions.js');
  ({ openSession } = await import('../../apps/console/src/lib/session-cookie.js'));
  ({ verifySession } = await import('../../apps/console/src/lib/session.js'));
  await p.saveClient({ id: 1, name: 'Bodega Uno', solutions: ['norte', 'manglai'] });
  await p.saveClient({ id: 2, name: 'Bodega Dos', solutions: ['norte'] });
  for (const t of [A, B]) {
    await waitFor(`norte activo en ${t}`, async () => (await p.db.provisioning(t).doc('norte').get()).data()?.state === 'activo');
    await waitFor(`usuario de ${t}`, async () => Boolean((await p.db.tenant(t).get()).data()?.idp_tenant_id));
  }
});
afterAll(() => p.stop());
beforeEach(() => jar.clear());

const taskId = async (): Promise<string> => (await p.db.tasks.where('tenant_id', '==', A).get()).docs[0]?.id as string;

describe('roles en la consola', () => {
  const DENIED = 'No tienes permiso para hacer esto';

  it('un mfw_viewer no puede ejecutar ninguna acción', async () => {
    await loginStaff('mfw_viewer');
    const f = form({ id: await taskId(), tenant: A, product: 'norte', cause: 'x', source: 'x', decision: 'aprobado' });
    const all = Object.entries(actions);
    expect(all.length).toBeGreaterThan(12);
    for (const [name, action] of all) expect(await action(null, f), name).toEqual({ ok: false, message: DENIED });
    expect((await p.db.tasks.doc(await taskId()).get()).data()?.status).toBe('abierta');
  });
  it('sin sesión tampoco', async () => {
    for (const [name, action] of Object.entries(actions)) expect(await action(null, form({})), name).toEqual({ ok: false, message: DENIED });
  });
  it('un operador cierra tareas, pero no rota claves ni reprocesa en lote', async () => {
    await loginStaff('mfw_operator');
    expect((await actions.completeTask(null, form({ id: await taskId() }))).ok).toBe(true);
    expect((await p.db.provisioning(A).doc('manglai').get()).data()?.state).toBe('activo');
    expect((await actions.rotateErp(null, form({ tenant: A }))).message).toBe(DENIED);
    expect((await actions.reprocessGroup(null, form({ cause: 'x' }))).message).toBe(DENIED);
  });
  it('el alta simulada no existe sin BRUJULA_DEMO, ni para un administrador', async () => {
    await loginStaff('mfw_admin');
    expect((await actions.simulateClient(null, form({}))).ok).toBe(false);
  });
});

describe('portal', () => {
  const erp = (over = {}): FormData => form({ odoo_url: 'http://127.0.0.1:5201/uno', service_user: 'brujula', api_key: 'test-only-erp-uno', ...over });

  it('un client_admin solo actúa sobre su cliente, aunque el formulario nombre a otro', async () => {
    p.odoo.createDb('uno', 'test-only-erp-uno');
    const { uid, idp } = await client(A);
    expect(await openSession(await idToken(uid, idp), idp)).toMatchObject({ role: 'client_admin', tenantId: A });
    const bad = await actions.portalRegisterErp(null, erp({ tenant: B, api_key: 'test-only-incorrecta' }));
    expect(bad).toMatchObject({ ok: false, message: expect.stringContaining('Odoo rechaza la credencial') as string });

    const ok = await actions.portalRegisterErp(null, erp({ tenant: B }));
    expect(ok).toMatchObject({ ok: true, secret: { webhook_url: expect.stringMatching(new RegExp(`/hooks/erp/${A}$`)) as string } });
    expect((await p.db.erpConnection(A).get()).data()?.status).toBe('conectado');
    expect((await p.db.erpConnection(B).get()).exists).toBe(false);

    expect((await actions.portalRevokeErp(null, form({ tenant: B }))).ok).toBe(true);
    expect((await p.db.erpConnection(A).get()).data()?.status).toBe('revocado');
  });
  it('un client_admin no puede usar las acciones de la consola', async () => {
    const { uid, idp } = await client(A);
    await openSession(await idToken(uid, idp), idp);
    for (const name of ['completeTask', 'retryProvision', 'testErp', 'rotateErp', 'decideMapping', 'discardQuarantine'] as const) {
      expect((await actions[name](null, form({ tenant: A, id: 'x' }))).ok, name).toBe(false);
    }
  });
});

describe('sesión', () => {
  it('cookie httpOnly y sin sesión para un usuario sin rol', async () => {
    await loginStaff('mfw_viewer');
    expect(jar.get('__session')?.options).toMatchObject({ httpOnly: true, sameSite: 'lax' });
    jar.clear();
    expect(await openSession(await idToken(await staff(null), null), null)).toBeNull();
    expect(jar.size).toBe(0);
  });
  it('el token de un cliente no abre sesión en otro', async () => {
    const a = await client(A);
    const b = await client(B);
    expect(await openSession(await idToken(a.uid, a.idp), b.idp)).toBeNull();
    expect(await openSession(await idToken(a.uid, a.idp), null)).toBeNull();
  });
  it('un claim de otro cliente no cambia el tenant', async () => {
    const b = await client(B);
    await auth().tenantManager().authForTenant(b.idp).setCustomUserClaims(b.uid, { role: 'client_admin', brujula_tenant_id: A });
    expect(await openSession(await idToken(b.uid, b.idp), b.idp)).toBeNull();
  });
  it('al dar de baja al cliente, su sesión abierta deja de valer', async () => {
    const { uid, idp } = await client(A);
    await openSession(await idToken(uid, idp), idp);
    const cookie = jar.get('__session')?.value;
    expect(await verifySession(cookie)).not.toBeNull();
    await p.saveClient({ id: 1, name: 'Bodega Uno', solutions: [], isClient: false });
    await waitFor('sesiones revocadas', async () => Boolean((await p.db.tenant(A).get()).data()?.sessions_revoked_at));
    expect(await verifySession(cookie)).toBeNull();
  });
});
