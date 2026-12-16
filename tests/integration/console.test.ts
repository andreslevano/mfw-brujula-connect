import type { Role } from '@brujula/shared';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startPlatform, waitFor, type Platform } from './harness.js';

/** Cookies de la petición simulada: lo único de Next que se sustituye. Sesiones, servicios y Firestore son reales. */
const jar = vi.hoisted(() => new Map<string, { value: string; options?: Record<string, unknown> }>());
vi.mock('next/headers', () => ({
  headers: () => new Headers({ host: 'consola.test' }),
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

describe('aislamiento entre clientes en la consola', () => {
  const OTHER = 'cus_test-only-ajeno';
  const FOREIGN = 'tn_test-only-ajeno-dos';
  const NOT_FOUND = 'No existe o no es de tu cuenta.';
  let data: typeof import('../../apps/console/src/lib/data.js');

  beforeAll(async () => {
    data = await import('../../apps/console/src/lib/data.js');
    const now = new Date().toISOString();
    await p.db.tenant(FOREIGN).set({
      customer_id: OTHER, name: 'Ajeno Dos', tax_id: 'B00000000', country: 'ES', admin_email: null, odoo_mfw_partner_id: 900_002,
      idp_tenant_id: null, status: 'activo', contracted: ['manglai'], created_at: now, updated_at: now,
      baja_started_at: null, baja_completed_at: null, sessions_revoked_at: null, erp_disabled_at: null,
    });
    await p.db.tasks.doc('test-only-tarea-ajena').set({
      customer_id: OTHER, tenant_id: FOREIGN, product: 'manglai', kind: 'alta', title: 'Tarea ajena', detail: 'x', status: 'abierta',
      created_at: now, done_by: null, done_at: null,
    });
  });

  it('el personal de MFW no ve clientes finales ni tareas de otro cliente', async () => {
    await loginStaff('mfw_admin');
    const s = await verifySession(jar.get('__session')?.value);
    expect(s?.customerId).toBe('cus_mobilityforwork');
    const tenants = await data.listTenants('cus_mobilityforwork');
    expect(tenants.map((t) => t.id)).toEqual(expect.arrayContaining([A, B]));
    expect(tenants.some((t) => t.id === FOREIGN)).toBe(false);
    expect(await data.getTenant('cus_mobilityforwork', FOREIGN)).toBeNull();
    expect((await data.listTasks('cus_mobilityforwork')).some((t) => t.tenant_id === FOREIGN)).toBe(false);
    expect((await data.counts(OTHER)).tasks).toBe(1);
  });

  it('una acción sobre algo de otro cliente responde como si no existiera, y no toca nada', async () => {
    await loginStaff('mfw_admin');
    expect(await actions.completeTask(null, form({ id: 'test-only-tarea-ajena' }))).toEqual({ ok: false, message: NOT_FOUND });
    expect(await actions.retryProvision(null, form({ tenant: FOREIGN, product: 'manglai' }))).toEqual({ ok: false, message: NOT_FOUND });
    expect(await actions.rotateErp(null, form({ tenant: FOREIGN }))).toEqual({ ok: false, message: NOT_FOUND });
    expect((await p.db.tasks.doc('test-only-tarea-ajena').get()).data()?.status).toBe('abierta');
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

describe('invitaciones del equipo (ADR 0025)', () => {
  let accept: typeof import('../../apps/console/src/app/api/invitacion/route.js')['POST'];
  beforeAll(async () => {
    ({ POST: accept } = await import('../../apps/console/src/app/api/invitacion/route.js'));
  });
  const request = (token: unknown, origin = 'http://consola.test'): Request =>
    new Request('http://consola.test/api/invitacion', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin, host: 'consola.test' },
      body: JSON.stringify({ token }),
    });
  const email = (): string => `test-only-invitada-${Date.now()}-${Math.random()}@mfw.example`;
  const roleOf = async (mail: string): Promise<unknown> => (await auth().getUserByEmail(mail)).customClaims?.role;
  async function invite(mail: string, role = 'mfw_viewer'): Promise<string> {
    jar.clear();
    await loginStaff('mfw_admin');
    const res = await actions.inviteStaff(null, form({ email: mail, role }));
    expect(res, res.message).toMatchObject({ ok: true });
    const url = res.invitation?.url ?? '';
    expect(url).toMatch(/^http:\/\/consola\.test\/invitacion#[\w-]{43}$/);
    return url.split('#')[1] ?? '';
  }

  it('aceptarla crea la cuenta con el rol de la invitación, y solo una vez', async () => {
    const mail = email();
    const token = await invite(mail, 'mfw_operator');
    // Hasta aceptarla no hay cuenta.
    await expect(auth().getUserByEmail(mail)).rejects.toMatchObject({ code: 'auth/user-not-found' });
    const res = await accept(request(token));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, email: mail });
    expect(await roleOf(mail)).toBe('mfw_operator');
    expect((await accept(request(token))).status).toBe(410);
  });

  it('el token no se guarda: el documento solo tiene su hash', async () => {
    const mail = email();
    const token = await invite(mail);
    const docs = (await p.db.fs.collection('staff_invitations').where('email', '==', mail).get()).docs;
    expect(docs).toHaveLength(1);
    expect(docs[0]?.id).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(docs[0]?.data())).not.toContain(token);
  });

  it('una revocada o caducada no sirve, y la respuesta es la misma que con un token inventado', async () => {
    const revoked = email();
    const token = await invite(revoked);
    const id = (await p.db.fs.collection('staff_invitations').where('email', '==', revoked).get()).docs[0]?.id ?? '';
    expect(await actions.revokeInvitation(null, form({ id }))).toMatchObject({ ok: true });
    expect((await accept(request(token))).status).toBe(410);
    expect(await actions.revokeInvitation(null, form({ id }))).toMatchObject({ ok: false });

    const expired = email();
    const old = await invite(expired);
    const ref = (await p.db.fs.collection('staff_invitations').where('email', '==', expired).get()).docs[0]?.ref;
    await ref?.update({ expires_at: new Date(Date.now() - 1000).toISOString() });
    expect((await accept(request(old))).status).toBe(410);

    const made_up = await accept(request('A'.repeat(43)));
    expect(made_up.status).toBe(410);
    expect((await accept(request('no-es-un-token'))).status).toBe(410);
    for (const mail of [revoked, expired]) await expect(auth().getUserByEmail(mail)).rejects.toMatchObject({ code: 'auth/user-not-found' });
  });

  it('rechaza otro origen', async () => {
    const token = await invite(email());
    expect((await accept(request(token, 'https://otro.example'))).status).toBe(403);
    expect((await accept(request(token))).status).toBe(200);
  });

  it('no se invita a quien ya tiene rol, ni con rol de administrador', async () => {
    const admin = (await auth().getUser(await staff('mfw_viewer'))).email as string;
    await loginStaff('mfw_admin');
    expect(await actions.inviteStaff(null, form({ email: admin, role: 'mfw_operator' }))).toMatchObject({ ok: false });
    expect(await roleOf(admin)).toBe('mfw_viewer');
    expect((await actions.inviteStaff(null, form({ email: email(), role: 'mfw_admin' }))).ok).toBe(false);
    expect((await actions.inviteStaff(null, form({ email: email(), role: 'client_admin' }))).ok).toBe(false);
  });

  it('aceptarla nunca cambia el rol de una cuenta que ya lo tiene', async () => {
    const mail = email();
    const token = await invite(mail, 'mfw_operator');
    // La cuenta aparece con otro rol entre la invitación y la aceptación.
    const u = await auth().createUser({ email: mail });
    await auth().setCustomUserClaims(u.uid, { role: 'mfw_viewer' });
    expect((await accept(request(token))).status).toBe(200);
    expect(await roleOf(mail)).toBe('mfw_viewer');
  });

  it('una cuenta antigua del registro con código (pending) no abre sesión; con invitación recibe su rol', async () => {
    const mail = email();
    const u = await auth().createUser({ email: mail });
    await auth().setCustomUserClaims(u.uid, { role: 'pending' });
    expect(await openSession(await idToken(u.uid, null), null)).toBeNull();
    const token = await invite(mail);
    expect((await accept(request(token))).status).toBe(200);
    expect(await roleOf(mail)).toBe('mfw_viewer');
    expect(await openSession(await idToken(u.uid, null), null)).toMatchObject({ role: 'mfw_viewer' });
  });

  it('solo un admin invita y revoca', async () => {
    for (const role of ['mfw_operator', 'mfw_viewer'] as const) {
      jar.clear();
      await loginStaff(role);
      expect(await actions.inviteStaff(null, form({ email: email(), role: 'mfw_viewer' }))).toEqual({ ok: false, message: 'No tienes permiso para hacer esto' });
      expect(await actions.revokeInvitation(null, form({ id: 'a'.repeat(64) }))).toEqual({ ok: false, message: 'No tienes permiso para hacer esto' });
    }
  });

  it('ya no existe el registro con código', async () => {
    const { existsSync } = await import('node:fs');
    expect(existsSync('apps/console/src/app/api/signup')).toBe(false);
  });
});
