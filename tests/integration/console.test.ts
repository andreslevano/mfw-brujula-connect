import { identityOf, IdpAdmin, MFW_CUSTOMER_ID, membersOf, reserveIdentity, tenantConfig, type CustomerRole, type Role } from '@brujula/shared';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLATFORM_OWNER, startPlatform, waitFor, type Platform } from './harness.js';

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
let mfwIdp: string;
const A = 'tn_bodega-uno';
const B = 'tn_bodega-dos';
const DENIED = 'No tienes permiso para hacer esto';

const form = (o: Record<string, string>): FormData => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const auth = () => getAuth(initializeApp({ projectId: 'demo-brujula' }, `t-${Math.random()}`));
const tenantAuth = (idp: string) => auth().tenantManager().authForTenant(idp);
const mail = (who = 'persona'): string => `test-only-${who}-${Date.now()}-${Math.random().toString(36).slice(2)}@cliente.example`;

async function idToken(uid: string, idp: string | null): Promise<string> {
  const a = auth();
  const token = await (idp ? a.tenantManager().authForTenant(idp) : a).createCustomToken(uid);
  const res = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token, returnSecureToken: true, ...(idp ? { tenantId: idp } : {}) }),
  });
  return ((await res.json()) as { idToken: string }).idToken;
}

/** Miembro de un cliente, como lo deja una invitación aceptada. */
async function member(role: CustomerRole, customerId = MFW_CUSTOMER_ID, idp = mfwIdp): Promise<{ uid: string; email: string }> {
  const email = mail(role);
  const u = await tenantAuth(idp).createUser({ email });
  await tenantAuth(idp).setCustomUserClaims(u.uid, { role, customer_id: customerId });
  await reserveIdentity(p.db, email, { level: 'cliente', customerId });
  const now = new Date().toISOString();
  await membersOf(p.db, customerId).doc(u.uid).set({ email, role, via: 'invitacion', status: 'activo', joined_at: now, updated_at: now, updated_by: 'test' });
  return { uid: u.uid, email };
}
async function login(role: CustomerRole): Promise<{ uid: string; email: string }> {
  jar.clear();
  const m = await member(role);
  const r = await openSession(await idToken(m.uid, mfwIdp), mfwIdp);
  expect(r.ok).toBe(true);
  return m;
}
/** Cuenta en el nivel de proyecto con el claim que se quiera (para probar lo que no debe entrar). */
async function projectUser(claims: Record<string, unknown> | null): Promise<string> {
  const u = await auth().createUser({ email: mail('proyecto') });
  if (claims) await auth().setCustomUserClaims(u.uid, claims);
  return u.uid;
}
async function loginOwner(): Promise<void> {
  jar.clear();
  const owner = await auth().getUserByEmail(PLATFORM_OWNER);
  expect((await openSession(await idToken(owner.uid, null), null)).ok).toBe(true);
}
async function client(tenantId: string): Promise<{ uid: string; idp: string }> {
  const idp = (await p.db.tenant(tenantId).get()).data()?.idp_tenant_id as string;
  const { users } = await tenantAuth(idp).listUsers(1);
  return { uid: users[0]?.uid as string, idp };
}

beforeAll(async () => {
  p = await startPlatform();
  actions = await import('../../apps/console/src/lib/actions.js');
  ({ openSession } = await import('../../apps/console/src/lib/session-cookie.js'));
  ({ verifySession } = await import('../../apps/console/src/lib/session.js'));
  mfwIdp = (await p.db.customer(MFW_CUSTOMER_ID).get()).data()?.idp_tenant_id as string;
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

describe('bootstrap de la plataforma', () => {
  it('deja a MobilityForWork con su tenant de acceso y al propietario en el nivel de proyecto', async () => {
    expect(mfwIdp).toBeTruthy();
    const owner = await auth().getUserByEmail(PLATFORM_OWNER);
    expect(owner.customClaims?.role).toBe('platform_owner');
    expect(owner.tenantId ?? null).toBeNull();
    expect(await identityOf(p.db, PLATFORM_OWNER)).toMatchObject({ level: 'plataforma', customer_id: null });
  });

  it('es idempotente y solo borra cuentas antiguas con la marca', async () => {
    const { bootstrapPlatform } = await import('../../scripts/lib/platform-bootstrap.js');
    const legacy = await projectUser({ role: 'mfw_admin' });
    const lines: string[] = [];
    const run = (deleteLegacy: boolean) =>
      bootstrapPlatform(p.db, auth(), new IdpAdmin('demo-brujula'), { ownerEmail: PLATFORM_OWNER, deleteLegacy, log: (l) => lines.push(l) });

    const again = await run(false);
    expect(again).toMatchObject({ customer: 'ya_existia', backfilled: 0, customerTenant: 'ya_existia', owner: 'ya_existia', legacyDeleted: 0 });
    expect(again.legacy).toBeGreaterThan(0);
    expect((await auth().getUser(legacy)).uid).toBe(legacy);
    expect((await p.db.customer(MFW_CUSTOMER_ID).get()).data()?.idp_tenant_id).toBe(mfwIdp);
    // El registro no lleva emails.
    expect(lines.join('\n')).not.toMatch(/@/);

    const purge = await run(true);
    expect(purge.legacyDeleted).toBe(purge.legacy);
    await expect(auth().getUser(legacy)).rejects.toMatchObject({ code: 'auth/user-not-found' });
    expect((await auth().getUserByEmail(PLATFORM_OWNER)).customClaims?.role).toBe('platform_owner');
  });

  it('no convierte en propietario a quien ya tiene acceso como cliente', async () => {
    const { bootstrapPlatform } = await import('../../scripts/lib/platform-bootstrap.js');
    const m = await member('customer_viewer');
    await expect(bootstrapPlatform(p.db, auth(), new IdpAdmin('demo-brujula'), { ownerEmail: m.email, deleteLegacy: false, log: () => undefined }))
      .rejects.toThrow(/una identidad/);
    await expect(auth().getUserByEmail(m.email)).rejects.toMatchObject({ code: 'auth/user-not-found' });
  });
});

describe('roles en la consola', () => {
  it('un customer_viewer no puede ejecutar ninguna acción', async () => {
    await login('customer_viewer');
    const f = form({ id: await taskId(), tenant: A, product: 'norte', cause: 'x', source: 'x', decision: 'aprobado', uid: 'x', role: 'customer_admin', email: mail(), customer: MFW_CUSTOMER_ID });
    const all = Object.entries(actions);
    expect(all.length).toBeGreaterThan(15);
    for (const [name, action] of all) expect(await action(null, f), name).toEqual({ ok: false, message: DENIED });
    expect((await p.db.tasks.doc(await taskId()).get()).data()?.status).toBe('abierta');
  });
  it('sin sesión tampoco', async () => {
    for (const [name, action] of Object.entries(actions)) expect(await action(null, form({})), name).toEqual({ ok: false, message: DENIED });
  });
  it('un operador cierra tareas, pero no rota claves, ni reprocesa en lote, ni gestiona cuentas', async () => {
    await login('customer_operator');
    expect((await actions.completeTask(null, form({ id: await taskId() }))).ok).toBe(true);
    expect((await p.db.provisioning(A).doc('manglai').get()).data()?.state).toBe('activo');
    expect((await actions.rotateErp(null, form({ tenant: A }))).message).toBe(DENIED);
    expect((await actions.reprocessGroup(null, form({ cause: 'x' }))).message).toBe(DENIED);
    expect((await actions.inviteMember(null, form({ email: mail(), role: 'customer_viewer' }))).message).toBe(DENIED);
  });
  it('el alta simulada no existe sin BRUJULA_DEMO, ni para un administrador', async () => {
    await login('customer_admin');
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
      baja_started_at: null, baja_completed_at: null, sessions_revoked_at: null, erp_disabled_at: null, routing: null, routing_check: null,
    });
    await p.db.tasks.doc('test-only-tarea-ajena').set({
      customer_id: OTHER, tenant_id: FOREIGN, product: 'manglai', kind: 'alta', title: 'Tarea ajena', detail: 'x', status: 'abierta',
      created_at: now, done_by: null, done_at: null,
    });
  });

  it('un admin de MobilityForWork no ve clientes finales ni tareas de otro cliente', async () => {
    await login('customer_admin');
    const s = await verifySession(jar.get('__session')?.value);
    expect(s).toMatchObject({ customerId: MFW_CUSTOMER_ID, level: 'cliente', customerName: 'MobilityForWork' });
    const tenants = await data.listTenants(MFW_CUSTOMER_ID);
    expect(tenants.map((t) => t.id)).toEqual(expect.arrayContaining([A, B]));
    expect(tenants.some((t) => t.id === FOREIGN)).toBe(false);
    expect(await data.getTenant(MFW_CUSTOMER_ID, FOREIGN)).toBeNull();
    expect((await data.listTasks(MFW_CUSTOMER_ID)).some((t) => t.tenant_id === FOREIGN)).toBe(false);
    expect((await data.counts(OTHER)).tasks).toBe(1);
  });

  it('Sistemas y Conexiones: cada cliente ve solo lo suyo, y los productos de MobilityForWork solo MobilityForWork (C9)', async () => {
    const { CATALOG, visibleTo } = await import('@brujula/shared/catalog');
    const mine = await data.listConnections(MFW_CUSTOMER_ID);
    expect(mine.map((c) => c.tenant.id)).toEqual(expect.arrayContaining([A, B]));
    expect(mine.some((c) => c.tenant.id === FOREIGN)).toBe(false);
    const theirs = await data.listConnections(OTHER);
    expect(theirs.map((c) => c.tenant.id)).toEqual([FOREIGN]);
    const otherCatalog = CATALOG.filter((e) => visibleTo(e, OTHER)).map((e) => e.type);
    expect(otherCatalog).not.toEqual(expect.arrayContaining(['avocat']));
    expect(otherCatalog.some((t) => ['avocat', 'norte', 'sur', 'manglai', 'wm-suite'].includes(t))).toBe(false);
  });

  it('una acción sobre algo de otro cliente responde como si no existiera, y no toca nada', async () => {
    await login('customer_admin');
    expect(await actions.completeTask(null, form({ id: 'test-only-tarea-ajena' }))).toEqual({ ok: false, message: NOT_FOUND });
    expect(await actions.retryProvision(null, form({ tenant: FOREIGN, product: 'manglai' }))).toEqual({ ok: false, message: NOT_FOUND });
    expect(await actions.rotateErp(null, form({ tenant: FOREIGN }))).toEqual({ ok: false, message: NOT_FOUND });
    expect((await p.db.tasks.doc('test-only-tarea-ajena').get()).data()?.status).toBe('abierta');
  });

  it('la ruta de un cliente final de otro cliente no se prepara, ni se comprueba, ni se cambia', async () => {
    await login('customer_admin');
    expect(await actions.v1TemplateAction(null, form({ tenant: FOREIGN }))).toEqual({ ok: false, message: NOT_FOUND });
    expect(await actions.checkParityAction(null, form({ tenant: FOREIGN, connection: 'con_testonlyajen' }))).toEqual({ ok: false, message: NOT_FOUND });
    expect(await actions.setRoutingAction(null, form({ tenant: FOREIGN, connection: '' }))).toEqual({ ok: false, message: NOT_FOUND });
    await login('customer_operator');
    expect(await actions.setRoutingAction(null, form({ tenant: A, connection: '' }))).toEqual({ ok: false, message: DENIED });
    expect(await actions.v1TemplateAction(null, form({ tenant: A }))).toEqual({ ok: false, message: DENIED });
    expect((await p.db.tenant(FOREIGN).get()).data()?.routing ?? null).toBeNull();
  });

  it('una entrega fallida de otro cliente no se ve ni se puede reenviar o descartar', async () => {
    const now = new Date().toISOString();
    await p.db.failedMessages.doc('test-only-fallido-ajeno').set({
      topic: 'data.material', event_id: 'test-only-evento', event_type: 'data.material.changed', customer_id: OTHER, tenant_id: FOREIGN,
      object: 'material', object_key: 'MAT-1', target_id: null, source_id: null, first_failed_at: now, last_failed_at: now, times: 1,
      last_message_id: null, status: 'pendiente', payload_ref: null, decided_by: null, decided_at: null,
    });
    expect((await data.listFailed(MFW_CUSTOMER_ID)).some((f) => f.id === 'test-only-fallido-ajeno')).toBe(false);
    expect((await data.counts(OTHER)).failed).toBe(1);
    await login('customer_admin');
    expect(await actions.replayFailedAction(null, form({ id: 'test-only-fallido-ajeno' }))).toEqual({ ok: false, message: NOT_FOUND });
    expect(await actions.discardFailedAction(null, form({ id: 'test-only-fallido-ajeno' }))).toEqual({ ok: false, message: NOT_FOUND });
    await login('customer_viewer');
    expect(await actions.replayFailedTargetAction(null, form({ target: '' }))).toEqual({ ok: false, message: DENIED });
    expect((await p.db.failedMessages.doc('test-only-fallido-ajeno').get()).data()?.status).toBe('pendiente');
  });

  describe('conexiones configuradas (plan, PR 10)', () => {
    const FOREIGN_CON = 'con_testonlyajen';
    const FOREIGN_SYS = 'sys_testonlyajen';
    beforeAll(async () => {
      const now = new Date().toISOString();
      await p.db.fs.collection('systems').doc(FOREIGN_SYS).set({
        type: 'odoo-19', name: 'Odoo ajeno', owner: { customer_id: OTHER, tenant_id: FOREIGN }, config: { url: 'http://127.0.0.1:5201/ajeno', service_user: 'x' },
        auth: { method: 'api_key', secret_ref: null, expires_at: null, rotated_at: null }, last_test: null, webhook: null, status: 'activo', rev: 0,
        created_at: now, created_by: 'test', updated_at: now, updated_by: 'test',
      });
      await p.db.fs.collection('connections').doc(FOREIGN_CON).set({
        customer_id: OTHER, tenant_id: FOREIGN, name: 'Conexión ajena', source_system_id: FOREIGN_SYS, published_version: null, draft_version: 1,
        publish_history: [], last_version: 1, status: 'borrador', rev: 0, created_at: now, created_by: 'test', updated_at: now, updated_by: 'test',
      });
    });

    it('la conexión de otro cliente no aparece, no se abre y no se puede tocar', async () => {
      expect(await data.getConnection(MFW_CUSTOMER_ID, FOREIGN_CON)).toBeNull();
      expect((await data.listConfiguredConnections(MFW_CUSTOMER_ID)).some((c) => c.id === FOREIGN_CON)).toBe(false);
      expect((await data.getConnection(OTHER, FOREIGN_CON))?.connection.name).toBe('Conexión ajena');
      await login('customer_admin');
      for (const action of [actions.validateConnectionAction, actions.publishConnectionAction, actions.rollbackConnectionAction]) {
        expect((await action(null, form({ connection: FOREIGN_CON, rev: '0' }))).ok).toBe(false);
      }
      expect((await actions.saveDraftAction(null, form({ connection: FOREIGN_CON, rev: '0', spec: '{"objects":[],"trigger":{"kind":"webhook"},"targets":[]}' }))).ok).toBe(false);
      expect(await actions.createConnectionAction(null, form({ name: 'x', source: FOREIGN_SYS }))).toEqual({ ok: false, message: NOT_FOUND });
      expect(await actions.proposeMappingAction(null, form({ connection: FOREIGN_CON, rev: '0', entity: 'material' }))).toEqual({ ok: false, message: NOT_FOUND });
      expect(await actions.simulateConnectionAction(null, form({ connection: FOREIGN_CON, entity: 'material' }))).toEqual({ ok: false, message: NOT_FOUND });
      expect((await p.db.fs.collection('connections').doc(FOREIGN_CON).get()).data()).toMatchObject({ rev: 0, status: 'borrador' });
    });

    it('un operador pausa destinos pero no edita ni publica; un viewer no hace nada', async () => {
      await login('customer_operator');
      expect(await actions.publishConnectionAction(null, form({ connection: FOREIGN_CON, rev: '0' }))).toEqual({ ok: false, message: DENIED });
      expect(await actions.saveDraftAction(null, form({ connection: FOREIGN_CON, rev: '0', spec: '{}' }))).toEqual({ ok: false, message: DENIED });
      expect(await actions.proposeMappingAction(null, form({ connection: FOREIGN_CON, rev: '0', entity: 'material' }))).toEqual({ ok: false, message: DENIED });
      expect(await actions.simulateConnectionAction(null, form({ connection: FOREIGN_CON, entity: 'material' }))).toEqual({ ok: false, message: DENIED });
      await login('customer_viewer');
      expect(await actions.setTargetEnabledAction(null, form({ connection: FOREIGN_CON, target: 'norte', enabled: 'false' }))).toEqual({ ok: false, message: DENIED });
    });
  });
});

describe('portal', () => {
  const erp = (over = {}): FormData => form({ odoo_url: 'http://127.0.0.1:5201/uno', service_user: 'brujula', api_key: 'test-only-erp-uno', ...over });

  it('un end_client_admin solo actúa sobre su cliente final, aunque el formulario nombre a otro', async () => {
    p.odoo.createDb('uno', 'test-only-erp-uno');
    const { uid, idp } = await client(A);
    expect(await openSession(await idToken(uid, idp), idp)).toMatchObject({ ok: true, session: { role: 'end_client_admin', level: 'portal', tenantId: A } });
    const bad = await actions.portalRegisterErp(null, erp({ tenant: B, api_key: 'test-only-incorrecta' }));
    expect(bad).toMatchObject({ ok: false, message: expect.stringContaining('Odoo rechaza la credencial') as string });

    const ok = await actions.portalRegisterErp(null, erp({ tenant: B }));
    expect(ok).toMatchObject({ ok: true, secret: { webhook_url: expect.stringMatching(new RegExp(`/hooks/erp/${A}$`)) as string } });
    expect((await p.db.erpConnection(A).get()).data()?.status).toBe('conectado');
    expect((await p.db.erpConnection(B).get()).exists).toBe(false);

    expect((await actions.portalRevokeErp(null, form({ tenant: B }))).ok).toBe(true);
    expect((await p.db.erpConnection(A).get()).data()?.status).toBe('revocado');
  });
  it('un end_client_admin no puede usar las acciones de la consola', async () => {
    const { uid, idp } = await client(A);
    await openSession(await idToken(uid, idp), idp);
    for (const name of ['completeTask', 'retryProvision', 'testErp', 'rotateErp', 'decideMapping', 'discardQuarantine', 'inviteMember'] as const) {
      expect((await actions[name](null, form({ tenant: A, id: 'x' }))).ok, name).toBe(false);
    }
  });
  it('el email del administrador del portal queda reservado para ese portal', async () => {
    const t = (await p.db.tenant(A).get()).data();
    expect(await identityOf(p.db, t?.admin_email as string)).toMatchObject({ level: 'portal', tenant_id: A, customer_id: MFW_CUSTOMER_ID });
  });
});

describe('sesión', () => {
  it('cookie httpOnly, de 4 horas en cliente y 1 en plataforma', async () => {
    await login('customer_viewer');
    expect(jar.get('__session')?.options).toMatchObject({ httpOnly: true, sameSite: 'lax', maxAge: 4 * 3600 });
    await loginOwner();
    expect(jar.get('__session')?.options).toMatchObject({ maxAge: 3600 });
  });
  it('sin rol, o con un rol antiguo, no hay sesión', async () => {
    for (const claims of [null, { role: 'mfw_admin' }, { role: 'mfw_viewer' }, { role: 'pending' }, { role: 'client_admin' }]) {
      expect(await openSession(await idToken(await projectUser(claims), null), null), JSON.stringify(claims)).toEqual({ ok: false, reason: 'rechazada' });
    }
    expect(jar.size).toBe(0);
  });
  it('un rol de cliente con un token de proyecto se rechaza, y un rol de plataforma con uno de cliente también', async () => {
    const uid = await projectUser({ role: 'customer_admin', customer_id: MFW_CUSTOMER_ID });
    expect((await openSession(await idToken(uid, null), null)).ok).toBe(false);
    const u = await tenantAuth(mfwIdp).createUser({ email: mail('falso-propietario') });
    await tenantAuth(mfwIdp).setCustomUserClaims(u.uid, { role: 'platform_owner' });
    expect((await openSession(await idToken(u.uid, mfwIdp), mfwIdp)).ok).toBe(false);
  });
  it('un claim de otro cliente en el tenant de MobilityForWork no abre sesión', async () => {
    const u = await tenantAuth(mfwIdp).createUser({ email: mail('claim-ajeno') });
    await tenantAuth(mfwIdp).setCustomUserClaims(u.uid, { role: 'customer_admin', customer_id: 'cus_test-only-ajeno' });
    expect((await openSession(await idToken(u.uid, mfwIdp), mfwIdp)).ok).toBe(false);
  });
  it('el token de un cliente final no abre sesión en otro, ni un claim de otro cliente final cambia el tenant', async () => {
    const a = await client(A);
    const b = await client(B);
    expect((await openSession(await idToken(a.uid, a.idp), b.idp)).ok).toBe(false);
    expect((await openSession(await idToken(a.uid, a.idp), null)).ok).toBe(false);
    await tenantAuth(b.idp).setCustomUserClaims(b.uid, { role: 'end_client_admin', brujula_tenant_id: A });
    expect((await openSession(await idToken(b.uid, b.idp), b.idp)).ok).toBe(false);
    await tenantAuth(b.idp).setCustomUserClaims(b.uid, { role: 'end_client_admin', brujula_tenant_id: B });
  });
  it('suspender al cliente corta sus sesiones en la siguiente petición', async () => {
    await login('customer_viewer');
    const cookie = jar.get('__session')?.value;
    expect(await verifySession(cookie)).not.toBeNull();
    await p.db.customer(MFW_CUSTOMER_ID).update({ status: 'suspendido' });
    try {
      expect(await verifySession(cookie)).toBeNull();
    } finally {
      await p.db.customer(MFW_CUSTOMER_ID).update({ status: 'activo' });
    }
    expect(await verifySession(cookie)).not.toBeNull();
  });
});

describe('plataforma', () => {
  const NEW = 'cus_test-only-nuevo';
  let newIdp: string;
  let accept: typeof import('../../apps/console/src/app/api/invitacion/route.js')['POST'];

  beforeAll(async () => {
    ({ POST: accept } = await import('../../apps/console/src/app/api/invitacion/route.js'));
    newIdp = await new IdpAdmin('demo-brujula').createTenant(tenantConfig('c', 'test-only-nuevo'));
    const now = new Date().toISOString();
    await p.db.customer(NEW).set({
      name: 'Cliente Nuevo', slug: 'test-only-nuevo', status: 'activo', idp_tenant_id: newIdp, provisioning: false, invite_scope: 'cualquiera', auto_join: false, created_at: now, updated_at: now,
    });
  });
  const request = (token: string): Request =>
    new Request('http://consola.test/api/invitacion', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://consola.test', host: 'consola.test' }, body: JSON.stringify({ token }),
    });

  it('el propietario no actúa dentro de ningún cliente', async () => {
    await loginOwner();
    const s = await verifySession(jar.get('__session')?.value);
    expect(s).toMatchObject({ level: 'plataforma', customerId: null, role: 'platform_owner' });
    for (const name of ['completeTask', 'retryProvision', 'rotateErp', 'inviteMember', 'removeMemberAction', 'portalRegisterErp'] as const) {
      expect(await actions[name](null, form({ tenant: A, id: 'x', email: mail(), role: 'customer_viewer', uid: 'x' })), name).toEqual({ ok: false, message: DENIED });
    }
  });

  it('invita al primer administrador de un cliente, que entra en su tenant y no ve nada de otro', async () => {
    await loginOwner();
    const email = mail('primer-admin');
    const res = await actions.inviteFirstAdmin(null, form({ customer: NEW, email }));
    expect(res, res.message).toMatchObject({ ok: true });
    const fragment = (res.invitation?.url ?? '').split('#')[1] ?? '';
    expect(fragment.startsWith(`${NEW}.`)).toBe(true);

    const r = await accept(request(fragment));
    expect(await r.json()).toEqual({ ok: true, email, idpTenantId: newIdp });
    const u = await tenantAuth(newIdp).getUserByEmail(email);
    expect(u.customClaims).toEqual({ role: 'customer_admin', customer_id: NEW });
    await expect(tenantAuth(mfwIdp).getUserByEmail(email)).rejects.toMatchObject({ code: 'auth/user-not-found' });

    jar.clear();
    expect(await openSession(await idToken(u.uid, newIdp), newIdp)).toMatchObject({ ok: true, session: { customerId: NEW, level: 'cliente' } });
    expect(await actions.completeTask(null, form({ id: await taskId() }))).toEqual({ ok: false, message: 'No existe o no es de tu cuenta.' });

    // Ya tiene administrador: la plataforma no invita a otro.
    await loginOwner();
    expect(await actions.inviteFirstAdmin(null, form({ customer: NEW, email: mail() }))).toMatchObject({ ok: false });
  });

  it('el propietario da de alta un cliente con su propio tenant, y el identificador no se repite', async () => {
    await loginOwner();
    const res = await actions.createCustomerAction(null, form({ name: 'Ñandú Logística, S.L.', slug: '' }));
    expect(res, res.message).toMatchObject({ ok: true });
    const created = (await p.db.customer('cus_nandu-logistica-s').get()).data();
    expect(created).toMatchObject({ name: 'Ñandú Logística, S.L.', status: 'activo', provisioning: false });
    expect(created?.idp_tenant_id).toBeTruthy();
    expect(created?.idp_tenant_id).not.toBe(mfwIdp);
    expect(created?.idp_tenant_id).not.toBe(newIdp);

    expect(await actions.createCustomerAction(null, form({ name: 'Otra', slug: 'nandu-logistica-s' }))).toMatchObject({ ok: false, message: 'Ya hay un cliente con ese identificador. Elige otro.' });
    expect(await actions.createCustomerAction(null, form({ name: 'Larga', slug: 'identificador-demasiado-largo' }))).toMatchObject({ ok: false });
    expect(await actions.createCustomerAction(null, form({ name: 'Mal', slug: '1-empieza-por-numero' }))).toMatchObject({ ok: false });
  });

  it('configurar el acceso de un cliente sin tenant lo crea, y no toma el de otro cliente', async () => {
    await loginOwner();
    const now = new Date().toISOString();
    await p.db.customer('cus_test-only-sinac').set({
      name: 'Sin acceso', slug: 'test-only-sinac', status: 'activo', idp_tenant_id: null, provisioning: false, invite_scope: 'cualquiera', auto_join: false, created_at: now, updated_at: now,
    });
    expect(await actions.ensureAccessAction(null, form({ customer: 'cus_test-only-sinac' }))).toMatchObject({ ok: true });
    const idp = (await p.db.customer('cus_test-only-sinac').get()).data()?.idp_tenant_id;
    expect(idp).toBeTruthy();

    // Un cliente cuyo nombre de tenant coincide con el de otro que ya lo tiene: se niega.
    await p.db.customer('cus_test-only-sinac2').set({
      name: 'Gemelo', slug: 'test-only-sinac', status: 'activo', idp_tenant_id: null, provisioning: false, invite_scope: 'cualquiera', auto_join: false, created_at: now, updated_at: now,
    });
    expect(await actions.ensureAccessAction(null, form({ customer: 'cus_test-only-sinac2' }))).toMatchObject({ ok: false, message: 'El tenant de acceso con ese nombre ya es de otro cliente.' });
    expect((await p.db.customer('cus_test-only-sinac2').get()).data()?.idp_tenant_id).toBeNull();
  });

  it('suspender corta las sesiones del cliente, y reactivar las deja volver', async () => {
    await loginOwner();
    const email = mail('suspendido');
    const u = await tenantAuth(newIdp).createUser({ email });
    await tenantAuth(newIdp).setCustomUserClaims(u.uid, { role: 'customer_viewer', customer_id: NEW });
    expect(await actions.setCustomerStatusAction(null, form({ customer: NEW, status: 'suspendido' }))).toMatchObject({ ok: true });
    jar.clear();
    expect(await openSession(await idToken(u.uid, newIdp), newIdp)).toMatchObject({ ok: false });
    await loginOwner();
    expect(await actions.setCustomerStatusAction(null, form({ customer: NEW, status: 'activo' }))).toMatchObject({ ok: true });
    jar.clear();
    expect(await openSession(await idToken(u.uid, newIdp), newIdp)).toMatchObject({ ok: true });
  });

  it('solo el propietario gestiona clientes', async () => {
    await login('customer_admin');
    expect(await actions.createCustomerAction(null, form({ name: 'X', slug: 'test-only-x' }))).toEqual({ ok: false, message: DENIED });
    expect(await actions.setCustomerStatusAction(null, form({ customer: MFW_CUSTOMER_ID, status: 'suspendido' }))).toEqual({ ok: false, message: DENIED });
    const support = await projectUser({ role: 'platform_support' });
    jar.clear();
    await openSession(await idToken(support, null), null);
    expect(await actions.createCustomerAction(null, form({ name: 'X', slug: 'test-only-x' }))).toEqual({ ok: false, message: DENIED });
    expect(await actions.ensureAccessAction(null, form({ customer: NEW }))).toEqual({ ok: false, message: DENIED });
    expect((await p.db.customer(MFW_CUSTOMER_ID).get()).data()?.status).toBe('activo');
  });

  it('solo el propietario invita al primer administrador', async () => {
    await login('customer_admin');
    expect(await actions.inviteFirstAdmin(null, form({ customer: NEW, email: mail() }))).toEqual({ ok: false, message: DENIED });
    const support = await projectUser({ role: 'platform_support' });
    jar.clear();
    await openSession(await idToken(support, null), null);
    expect(await actions.inviteFirstAdmin(null, form({ customer: NEW, email: mail() }))).toEqual({ ok: false, message: DENIED });
  });
});

describe('invitaciones de un cliente (ADR 0025 y 0028)', () => {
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
  const invitations = () => p.db.fs.collection(`customers/${MFW_CUSTOMER_ID}/invitations`);
  const roleOf = async (email: string): Promise<unknown> => (await tenantAuth(mfwIdp).getUserByEmail(email)).customClaims?.role;
  async function invite(email: string, role: Role = 'customer_viewer'): Promise<string> {
    await login('customer_admin');
    const res = await actions.inviteMember(null, form({ email, role }));
    expect(res, res.message).toMatchObject({ ok: true });
    const url = res.invitation?.url ?? '';
    expect(url).toMatch(/^http:\/\/consola\.test\/invitacion#cus_mobilityforwork\.[\w-]{43}$/);
    return url.split('#')[1] ?? '';
  }

  it('aceptarla crea la cuenta en el tenant del cliente, con su rol, y solo una vez', async () => {
    const email = mail();
    const token = await invite(email, 'customer_operator');
    await expect(tenantAuth(mfwIdp).getUserByEmail(email)).rejects.toMatchObject({ code: 'auth/user-not-found' });
    const res = await accept(request(token));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, email, idpTenantId: mfwIdp });
    expect(await roleOf(email)).toBe('customer_operator');
    await expect(auth().getUserByEmail(email)).rejects.toMatchObject({ code: 'auth/user-not-found' });
    expect(await identityOf(p.db, email)).toMatchObject({ level: 'cliente', customer_id: MFW_CUSTOMER_ID });
    expect((await accept(request(token))).status).toBe(410);
  });

  it('el token no se guarda: el documento solo tiene su hash', async () => {
    const email = mail();
    const token = await invite(email);
    const docs = (await invitations().where('email', '==', email).get()).docs;
    expect(docs).toHaveLength(1);
    expect(docs[0]?.id).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(docs[0]?.data())).not.toContain(token.split('.')[1]);
  });

  it('una revocada, caducada, inventada o de otro cliente no sirve, con la misma respuesta', async () => {
    const revoked = mail();
    const token = await invite(revoked);
    const id = (await invitations().where('email', '==', revoked).get()).docs[0]?.id ?? '';
    expect(await actions.revokeInvitation(null, form({ id }))).toMatchObject({ ok: true });
    expect((await accept(request(token))).status).toBe(410);
    expect(await actions.revokeInvitation(null, form({ id }))).toMatchObject({ ok: false });

    const expired = mail();
    const old = await invite(expired);
    await (await invitations().where('email', '==', expired).get()).docs[0]?.ref.update({ expires_at: new Date(Date.now() - 1000).toISOString() });
    expect((await accept(request(old))).status).toBe(410);

    const other = await invite(mail());
    expect((await accept(request(other.replace(MFW_CUSTOMER_ID, 'cus_test-only-ajeno')))).status).toBe(410);
    expect((await accept(request(`${MFW_CUSTOMER_ID}.${'A'.repeat(43)}`))).status).toBe(410);
    expect((await accept(request('no-es-un-token'))).status).toBe(410);
    for (const email of [revoked, expired]) await expect(tenantAuth(mfwIdp).getUserByEmail(email)).rejects.toMatchObject({ code: 'auth/user-not-found' });
  });

  it('rechaza otro origen', async () => {
    const token = await invite(mail());
    expect((await accept(request(token, 'https://otro.example'))).status).toBe(403);
    expect((await accept(request(token))).status).toBe(200);
  });

  it('un email, una identidad: no se invita a quien ya entra en otro sitio', async () => {
    await login('customer_admin');
    const portal = (await p.db.tenant(A).get()).data()?.admin_email as string;
    for (const email of [PLATFORM_OWNER, portal]) {
      expect(await actions.inviteMember(null, form({ email, role: 'customer_viewer' })), email).toMatchObject({ ok: false });
    }
    const m = await member('customer_viewer');
    await login('customer_admin');
    expect(await actions.inviteMember(null, form({ email: m.email, role: 'customer_admin' }))).toMatchObject({ ok: false });
    expect(await roleOf(m.email)).toBe('customer_viewer');
  });

  it('si el email aparece en otro sitio antes de aceptarla, no se crea nada y la invitación sigue pendiente', async () => {
    const email = mail();
    const token = await invite(email);
    await reserveIdentity(p.db, email, { level: 'portal', customerId: MFW_CUSTOMER_ID, tenantId: B });
    expect((await accept(request(token))).status).toBe(409);
    await expect(tenantAuth(mfwIdp).getUserByEmail(email)).rejects.toMatchObject({ code: 'auth/user-not-found' });
    expect((await invitations().where('email', '==', email).get()).docs[0]?.data().used_at).toBeNull();
  });

  it('solo un admin invita y revoca', async () => {
    for (const role of ['customer_operator', 'customer_viewer'] as const) {
      await login(role);
      expect(await actions.inviteMember(null, form({ email: mail(), role: 'customer_viewer' }))).toEqual({ ok: false, message: DENIED });
      expect(await actions.revokeInvitation(null, form({ id: 'a'.repeat(64) }))).toEqual({ ok: false, message: DENIED });
    }
  });

  it('ya no existe el registro con código', async () => {
    const { existsSync } = await import('node:fs');
    expect(existsSync('apps/console/src/app/api/signup')).toBe(false);
  });
});

describe('miembros', () => {
  it('cambiar el rol cierra las sesiones de esa persona', async () => {
    const op = await member('customer_operator');
    await openSession(await idToken(op.uid, mfwIdp), mfwIdp);
    const cookie = jar.get('__session')?.value;
    expect(await verifySession(cookie)).toMatchObject({ role: 'customer_operator' });
    // La revocación vale para lo emitido antes de su segundo: en la vida real la sesión no se abre en el mismo.
    await new Promise((r) => setTimeout(r, 1100));

    await login('customer_admin');
    expect(await actions.changeMemberRole(null, form({ uid: op.uid, role: 'customer_viewer' }))).toMatchObject({ ok: true });
    expect((await tenantAuth(mfwIdp).getUser(op.uid)).customClaims).toEqual({ role: 'customer_viewer', customer_id: MFW_CUSTOMER_ID });
    expect(await verifySession(cookie)).toBeNull();
  });

  it('retirar el acceso desactiva la cuenta y cierra sus sesiones', async () => {
    const v = await member('customer_viewer');
    await openSession(await idToken(v.uid, mfwIdp), mfwIdp);
    const cookie = jar.get('__session')?.value;
    await login('customer_admin');
    expect(await actions.removeMemberAction(null, form({ uid: v.uid }))).toMatchObject({ ok: true });
    expect((await tenantAuth(mfwIdp).getUser(v.uid)).disabled).toBe(true);
    expect(await verifySession(cookie)).toBeNull();
    expect((await membersOf(p.db, MFW_CUSTOMER_ID).doc(v.uid).get()).data()?.status).toBe('retirado');
  });

  it('nadie se cambia a sí mismo, ni se toca a alguien de otro cliente', async () => {
    const me = await login('customer_admin');
    expect(await actions.removeMemberAction(null, form({ uid: me.uid }))).toMatchObject({ ok: false });
    expect(await actions.changeMemberRole(null, form({ uid: me.uid, role: 'customer_viewer' }))).toMatchObject({ ok: false });
    const foreign = await projectUser({ role: 'customer_admin' });
    expect(await actions.removeMemberAction(null, form({ uid: foreign }))).toMatchObject({ ok: false, message: 'No existe o no es de tu cuenta.' });
  });

  it('siempre queda al menos un administrador activo', async () => {
    await login('customer_admin');
    const other = await member('customer_admin');
    // Solo `other` queda activo como administrador en Firestore; la sesión de quien actúa sigue valiendo.
    for (const d of (await membersOf(p.db, MFW_CUSTOMER_ID).where('role', '==', 'customer_admin').get()).docs) {
      if (d.id !== other.uid) await d.ref.update({ status: 'retirado' });
    }
    expect(await actions.changeMemberRole(null, form({ uid: other.uid, role: 'customer_viewer' }))).toMatchObject({ ok: false, message: expect.stringContaining('único administrador') as string });
    expect(await actions.removeMemberAction(null, form({ uid: other.uid }))).toMatchObject({ ok: false });
    expect((await tenantAuth(mfwIdp).getUser(other.uid)).customClaims?.role).toBe('customer_admin');
  });
});

describe('acceso por email (/api/acceso)', () => {
  let post: typeof import('../../apps/console/src/app/api/acceso/route.js')['POST'];
  beforeAll(async () => {
    ({ POST: post } = await import('../../apps/console/src/app/api/acceso/route.js'));
  });
  const request = (email: string, origin = 'http://consola.test'): Request =>
    new Request('http://consola.test/api/acceso', {
      method: 'POST', headers: { 'content-type': 'application/json', origin, host: 'consola.test' }, body: JSON.stringify({ email }),
    });
  /** El emulador guarda los códigos de cada tenant aparte: se miran el proyecto y el tenant de MobilityForWork. */
  async function codesFor(email: string): Promise<{ oobLink: string }[]> {
    const lists = await Promise.all(['', `/tenants/${mfwIdp}`].map(async (scope) => {
      const res = await fetch(`http://127.0.0.1:9099/emulator/v1/projects/demo-brujula${scope}/oobCodes`);
      return ((await res.json()) as { oobCodes: { email: string; oobLink: string; requestType: string }[] }).oobCodes;
    }));
    return lists.flat().filter((c) => c.email === email && c.requestType === 'EMAIL_SIGNIN');
  }

  it('misma respuesta exista o no la cuenta; el enlace va al tenant de su cliente', async () => {
    const m = await member('customer_viewer');
    const unknown = mail('sin-cuenta');
    for (const email of [m.email, unknown]) {
      const res = await post(request(email));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    }
    expect(await codesFor(unknown)).toHaveLength(0);
    const [code] = await codesFor(m.email);
    expect(decodeURIComponent(code?.oobLink ?? '')).toContain(`/login?t=${mfwIdp}`);
  });

  it('rechaza otro origen y no envía nada', async () => {
    const m = await member('customer_viewer');
    expect((await post(request(m.email, 'https://otro.example'))).status).toBe(403);
    expect(await codesFor(m.email)).toHaveLength(0);
  });
});

describe('entrada por dominio (§4.4)', () => {
  const domain = `test-only-dominio-${Date.now()}.example`;
  const at = (email: string) => `${email.split('@')[0]}@${domain}`;
  const dns = (txt: string[]) => p.db.fs.collection('local_dns').doc(domain).set({ txt });
  let route: typeof import('../../apps/console/src/app/api/acceso/route.js')['POST'];
  let shared: typeof import('@brujula/shared');
  const ask = async (email: string) => {
    const res = await route(new Request('http://consola.test/api/acceso', {
      method: 'POST', headers: { origin: 'http://consola.test', host: 'consola.test', 'content-type': 'application/json', 'x-forwarded-for': `10.0.0.${Math.floor(Math.random() * 250)}` },
      body: JSON.stringify({ email }),
    }));
    return { status: res.status, body: await res.json() };
  };
  const pendingOf = async (email: string) => (await p.db.fs.collection('pending_joins').where('email', '==', email).get()).docs[0];

  beforeAll(async () => {
    ({ POST: route } = await import('../../apps/console/src/app/api/acceso/route.js'));
    shared = await import('@brujula/shared');
  });

  it('solo la plataforma añade dominios; uno por cliente y nunca de correo gratuito', async () => {
    await login('customer_admin');
    expect(await actions.addDomainAction(null, form({ customer: MFW_CUSTOMER_ID, domain }))).toEqual({ ok: false, message: DENIED });
    await loginOwner();
    expect((await actions.addDomainAction(null, form({ customer: MFW_CUSTOMER_ID, domain }))).ok).toBe(true);
    expect(await actions.addDomainAction(null, form({ customer: MFW_CUSTOMER_ID, domain: 'gmail.com' }))).toMatchObject({ ok: false });
    const other = 'cus_test-only-otro-dominio';
    const now = new Date().toISOString();
    await p.db.customer(other).set({ name: 'Otro', slug: 'test-only-otro-dominio', status: 'activo', idp_tenant_id: null, provisioning: false, invite_scope: 'cualquiera', auto_join: false, created_at: now, updated_at: now });
    expect(await actions.addDomainAction(null, form({ customer: other, domain }))).toEqual({ ok: false, message: 'Ese dominio ya es de otro cliente.' });
  });

  it('sin el TXT no se verifica, y sin dominio verificado no se activa la entrada automática', async () => {
    await loginOwner();
    expect((await actions.verifyDomainAction(null, form({ customer: MFW_CUSTOMER_ID, domain }))).ok).toBe(false);
    await login('customer_admin');
    expect(await actions.setAutoJoinAction(null, form({ enabled: 'true' }))).toMatchObject({ ok: false, message: expect.stringContaining('dominio verificado') });
    const token = (await shared.listDomains(p.db, MFW_CUSTOMER_ID)).find((d) => d.domain === domain)?.token ?? '';
    await dns(['otra-cosa', shared.txtValue(token)]);
    await loginOwner();
    expect(await actions.verifyDomainAction(null, form({ customer: MFW_CUSTOMER_ID, domain }))).toMatchObject({ ok: true });
  });

  it('con la entrada desactivada no se crea nada, y la respuesta es la misma que para un email cualquiera', async () => {
    const email = at(mail('sin-entrada'));
    const unknown = await ask(mail('desconocido'));
    expect(await ask(email)).toEqual(unknown);
    expect(await shared.identityOf(p.db, email)).toBeNull();
  });

  it('con la entrada activada, la cuenta se crea sin rol y solo recibe Auditor con el email demostrado', async () => {
    await login('customer_admin');
    expect((await actions.setAutoJoinAction(null, form({ enabled: 'true' }))).ok).toBe(true);
    const email = at(mail('entra'));
    expect(await ask(email)).toEqual(await ask(mail('otro-desconocido')));
    const pending = await pendingOf(email);
    expect(pending).toBeDefined();
    const uid = pending?.id as string;
    expect((await tenantAuth(mfwIdp).getUser(uid)).customClaims ?? {}).toEqual({});

    // Sin demostrar el email no hay sesión ni rol.
    jar.clear();
    expect(await openSession(await idToken(uid, mfwIdp), mfwIdp)).toEqual({ ok: false, reason: 'rechazada' });
    await tenantAuth(mfwIdp).updateUser(uid, { emailVerified: true });
    expect(await openSession(await idToken(uid, mfwIdp), mfwIdp)).toEqual({ ok: false, reason: 'reintentar' });
    expect(await openSession(await idToken(uid, mfwIdp), mfwIdp)).toMatchObject({ ok: true, session: { role: 'customer_viewer', customerId: MFW_CUSTOMER_ID, level: 'cliente' } });
    expect((await membersOf(p.db, MFW_CUSTOMER_ID).doc(uid).get()).data()).toMatchObject({ via: 'dominio', domain, role: 'customer_viewer', status: 'activo' });
    expect(await pendingOf(email)).toBeUndefined();
    // Nunca un rol de plataforma, ni otro cliente.
    expect((await tenantAuth(mfwIdp).getUser(uid)).customClaims).toEqual({ role: 'customer_viewer', customer_id: MFW_CUSTOMER_ID });
  });

  it('si la entrada se desactiva antes de la primera sesión, no hay rol', async () => {
    await login('customer_admin');
    const email = at(mail('tarde'));
    await ask(email);
    const uid = (await pendingOf(email))?.id as string;
    expect((await actions.setAutoJoinAction(null, form({ enabled: 'false' }))).ok).toBe(true);
    await tenantAuth(mfwIdp).updateUser(uid, { emailVerified: true });
    jar.clear();
    expect(await openSession(await idToken(uid, mfwIdp), mfwIdp)).toEqual({ ok: false, reason: 'rechazada' });
    // Lo que no entra en 24 horas se borra y el email queda libre.
    expect(await shared.sweepPendingJoins(p.db, shared.firebaseTenantAccounts(auth()), new Date(Date.now() + 25 * 3_600_000))).toBeGreaterThanOrEqual(1);
    await expect(tenantAuth(mfwIdp).getUser(uid)).rejects.toThrow();
    expect(await shared.identityOf(p.db, email)).toBeNull();
    await login('customer_admin');
    expect((await actions.setAutoJoinAction(null, form({ enabled: 'true' }))).ok).toBe(true);
  });

  it('sin el TXT, la comprobación diaria suspende la entrada por ese dominio', async () => {
    await dns([]);
    const r = await shared.recheckDomains(p.db, new shared.FirestoreTxtResolver(p.db), new Date(Date.now() + 25 * 3_600_000));
    expect(r.suspended.map((d) => d.domain)).toContain(domain);
    expect(await shared.joinableCustomer(p.db, at(mail('suspendido')))).toBeNull();
    const token = (await shared.listDomains(p.db, MFW_CUSTOMER_ID)).find((d) => d.domain === domain)?.token ?? '';
    await dns([shared.txtValue(token)]);
    await loginOwner();
    expect((await actions.verifyDomainAction(null, form({ customer: MFW_CUSTOMER_ID, domain }))).ok).toBe(true);
  });

  it('retirar el dominio corta el acceso de quien entró por él; un administrador decide si vuelve', async () => {
    const email = at(mail('retirada'));
    await ask(email);
    const uid = (await pendingOf(email))?.id as string;
    await tenantAuth(mfwIdp).updateUser(uid, { emailVerified: true });
    jar.clear();
    await openSession(await idToken(uid, mfwIdp), mfwIdp);
    const opened = await openSession(await idToken(uid, mfwIdp), mfwIdp);
    expect(opened.ok).toBe(true);
    const cookie = [...jar.values()][0]?.value;
    // La revocación vale para lo emitido antes de su segundo: en la vida real la sesión no se abre en el mismo.
    await new Promise((r) => setTimeout(r, 1100));

    await loginOwner();
    expect(await actions.removeDomainAction(null, form({ customer: MFW_CUSTOMER_ID, domain }))).toMatchObject({ ok: true, message: expect.stringContaining('perdido el acceso') });
    expect(await verifySession(cookie)).toBeNull();
    expect((await membersOf(p.db, MFW_CUSTOMER_ID).doc(uid).get()).data()?.status).toBe('sin_acceso');

    // Un operador no puede devolverle el acceso; un administrador sí.
    await login('customer_operator');
    expect(await actions.restoreMemberAction(null, form({ uid, role: 'customer_operator' }))).toEqual({ ok: false, message: DENIED });
    await login('customer_admin');
    expect((await actions.restoreMemberAction(null, form({ uid, role: 'customer_operator' }))).ok).toBe(true);
    jar.clear();
    expect(await openSession(await idToken(uid, mfwIdp), mfwIdp)).toMatchObject({ ok: true, session: { role: 'customer_operator' } });
  });

  it('con las invitaciones limitadas a los dominios verificados, solo se invita a esos dominios', async () => {
    await loginOwner();
    expect((await actions.addDomainAction(null, form({ customer: MFW_CUSTOMER_ID, domain }))).ok).toBe(true);
    const token = (await shared.listDomains(p.db, MFW_CUSTOMER_ID)).find((d) => d.domain === domain)?.token ?? '';
    await dns([shared.txtValue(token)]);
    expect((await actions.verifyDomainAction(null, form({ customer: MFW_CUSTOMER_ID, domain }))).ok).toBe(true);
    await p.db.customer(MFW_CUSTOMER_ID).update({ invite_scope: 'dominios_verificados' });
    try {
      await login('customer_admin');
      expect(await actions.inviteMember(null, form({ email: mail('fuera'), role: 'customer_viewer' }))).toMatchObject({ ok: false, message: expect.stringContaining('dominios verificados') });
      expect((await actions.inviteMember(null, form({ email: at(mail('dentro')), role: 'customer_viewer' }))).ok).toBe(true);
    } finally {
      await p.db.customer(MFW_CUSTOMER_ID).update({ invite_scope: 'cualquiera', auto_join: false });
    }
  });
});

describe('plataforma global (plan, PR 11)', () => {
  let platform: typeof import('../../apps/console/src/lib/platform.js');
  const OTRO = 'cus_test-only-global';
  const actorOf = (customer_id: string) => ({ email: 'test-only-admin@global.example', role: 'customer_admin', customer_id });

  async function connection(customerId: string, name: string): Promise<string> {
    const s = await p.call('orchestrator', '/internal/config/systems', {
      actor: actorOf(customerId), type: 'odoo-19', name: `Odoo ${name}`, config: { url: 'https://odoo.test-only.example', service_user: 'brujula-service' },
    });
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    const c = await p.call('orchestrator', '/internal/config/connections', { actor: actorOf(customerId), name, source_system_id: s.body.id });
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    return String(c.body.id);
  }
  async function loginSupport(): Promise<void> {
    jar.clear();
    const uid = await projectUser({ role: 'platform_support' });
    expect((await openSession(await idToken(uid, null), null)).ok).toBe(true);
  }

  beforeAll(async () => {
    platform = await import('../../apps/console/src/lib/platform.js');
    const now = new Date().toISOString();
    await p.db.customer(OTRO).set({ name: 'Global Dos', slug: 'test-only-global', status: 'activo', idp_tenant_id: null, provisioning: false, invite_scope: 'cualquiera', auto_join: false, created_at: now, updated_at: now });
  });

  it('soporte ve las conexiones de todos los clientes y filtra por cliente y por origen', async () => {
    const mine = await connection(MFW_CUSTOMER_ID, 'Global uno');
    const theirs = await connection(OTRO, 'Global dos');
    await loginSupport();
    const all = await platform.platformConnections({});
    expect(all.rows.map((r) => r.id)).toEqual(expect.arrayContaining([mine, theirs]));
    const onlyTheirs = await platform.platformConnections({ cliente: OTRO });
    expect(onlyTheirs.rows.map((r) => r.id)).toEqual([theirs]);
    expect(onlyTheirs.rows[0]).toMatchObject({ customer: 'Global Dos', sourceType: 'odoo-19', status: 'borrador' });
    expect((await platform.platformConnections({ origen: 'webhook' })).rows.map((r) => r.id)).not.toContain(mine);
    // Nunca configuración interna ni credenciales: solo nombres, tipos y estado.
    expect(JSON.stringify(all.rows)).not.toContain('odoo.test-only.example');
  });

  it('cada vista deja su evento, con quién, qué cliente y qué filtros', async () => {
    await loginSupport();
    await platform.platformConnections({ cliente: OTRO, estado: 'borrador' });
    await platform.platformHealth();
    const events = await platform.platformAccess();
    const conn = events.find((e) => e.view === 'plataforma.conexiones' && e.customer_id === OTRO);
    expect(conn).toMatchObject({ actor_role: 'platform_support', filters: `cliente=${OTRO}&estado=borrador`, results: 1 });
    expect(events.some((e) => e.view === 'plataforma.salud' && e.customer_id === null)).toBe(true);
    // Mirar los accesos también queda registrado.
    expect((await platform.platformAccess()).some((e) => e.view === 'plataforma.accesos')).toBe(true);
  });

  it('la salud solo da recuentos por cliente', async () => {
    await loginOwner();
    const rows = await platform.platformHealth();
    expect(rows.map((r) => r.customerId)).toEqual(expect.arrayContaining([MFW_CUSTOMER_ID, OTRO]));
    for (const r of rows) expect(Object.keys(r).sort()).toEqual(['customer', 'customerId', 'deliveryErrors', 'erpErrors', 'expiring', 'failed', 'parked', 'quarantine']);
  });

  it('un cliente, sea cual sea su rol, no ve nada de la plataforma ni deja evento', async () => {
    await loginOwner();
    const before = (await platform.platformAccess()).length;
    for (const role of ['customer_admin', 'customer_operator', 'customer_viewer'] as const) {
      await login(role);
      await expect(platform.platformConnections({})).rejects.toThrow(DENIED);
      await expect(platform.platformHealth()).rejects.toThrow(DENIED);
      await expect(platform.platformAccess()).rejects.toThrow(DENIED);
    }
    await loginOwner();
    // Solo el evento de esta última consulta, más el de la anterior: nada de los intentos de los clientes.
    expect((await platform.platformAccess()).length).toBeLessThanOrEqual(before + 2);
  });
});

describe('historial y equipo de la plataforma (plan, PR 12)', () => {
  let data: typeof import('../../apps/console/src/lib/data.js');
  let platform: typeof import('../../apps/console/src/lib/platform.js');
  const admin = { email: 'test-only-admin@historial.example', role: 'customer_admin', customer_id: MFW_CUSTOMER_ID };
  const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

  beforeAll(async () => {
    data = await import('../../apps/console/src/lib/data.js');
    platform = await import('../../apps/console/src/lib/platform.js');
  });

  it('el historial de un sistema y de una conexión sale de config_changes, solo del cliente de la sesión', async () => {
    const s = await p.call('orchestrator', '/internal/config/systems', { actor: admin, type: 'odoo-19', name: 'Odoo historial', config: { url: 'https://odoo.test-only.example', service_user: 'brujula-service' } });
    expect(s.status).toBe(200);
    const c = await p.call('orchestrator', '/internal/config/connections', { actor: admin, name: 'Historial', source_system_id: s.body.id });
    expect(c.status).toBe(200);
    const sys = await data.configHistory(MFW_CUSTOMER_ID, { objectPrefix: String(s.body.id) });
    expect(sys.map((r) => `${r.object_type}:${r.action}`)).toEqual(['sistema:crear']);
    const conn = await data.configHistory(MFW_CUSTOMER_ID, { objectPrefix: String(c.body.id) });
    expect(conn[0]).toMatchObject({ object_type: 'conexion', action: 'crear', actor: admin.email, version: 1 });
    // Otro cliente no ve nada de esto, aunque pida el mismo objeto.
    expect(await data.configHistory('cus_test-only-otro', { objectPrefix: String(s.body.id) })).toEqual([]);
    // Nunca secretos: solo referencias, tapadas si hiciera falta.
    expect(JSON.stringify(sys)).not.toContain('test-only-secret');
  });

  it('soporte ve la plataforma y el equipo, pero no cambia nada', async () => {
    jar.clear();
    const uid = await projectUser({ role: 'platform_support' });
    expect((await openSession(await idToken(uid, null), null)).ok).toBe(true);
    const team = await platform.platformTeam();
    expect(team.rows.some((m) => m.role === 'platform_owner')).toBe(true);
    for (const r of [
      await actions.addSupportAction(null, fd({ email: 'test-only-nuevo@soporte.example' })),
      await actions.removeSupportAction(null, fd({ uid })),
      await actions.createCustomerAction(null, fd({ name: 'Test only soporte' })),
      await actions.inviteFirstAdmin(null, fd({ customer: MFW_CUSTOMER_ID, email: 'test-only-x@soporte.example' })),
    ]) expect(r).toMatchObject({ ok: false, message: DENIED });
  });

  it('el propietario añade y retira soporte; nunca a alguien que ya es cliente ni al propietario', async () => {
    await loginOwner();
    const email = 'test-only-soporte@plataforma.example';
    expect(await actions.addSupportAction(null, fd({ email }))).toMatchObject({ ok: true });
    const user = await auth().getUserByEmail(email);
    expect(user.customClaims).toEqual({ role: 'platform_support' });
    expect(await actions.addSupportAction(null, fd({ email }))).toMatchObject({ ok: true, message: 'Ese email ya era de soporte.' });
    expect((await platform.platformTeam()).rows.find((m) => m.email === email)?.role).toBe('platform_support');

    const owner = await auth().getUserByEmail(PLATFORM_OWNER);
    expect(await actions.addSupportAction(null, fd({ email: PLATFORM_OWNER }))).toMatchObject({ ok: false });
    expect(await actions.removeSupportAction(null, fd({ uid: owner.uid }))).toMatchObject({ ok: false });
    expect((await auth().getUser(owner.uid)).customClaims).toEqual({ role: 'platform_owner' });

    // Un email que ya entra como cliente: una persona, una identidad.
    const clientEmail = 'test-only-cliente@soporte.example';
    expect(await reserveIdentity(p.db, clientEmail, { level: 'cliente', customerId: MFW_CUSTOMER_ID })).toBe('nueva');
    expect(await actions.addSupportAction(null, fd({ email: clientEmail }))).toMatchObject({ ok: false, message: expect.stringContaining('una persona, una identidad') });
    await expect(auth().getUserByEmail(clientEmail)).rejects.toThrow();

    // Al retirar bien, vuelve a la página desde el servidor con el aviso (`?retirado=`).
    await expect(actions.removeSupportAction(null, fd({ uid: user.uid }))).rejects.toThrow('NEXT_REDIRECT');
    await expect(auth().getUser(user.uid)).rejects.toThrow();
    // Libre otra vez: se puede volver a añadir.
    expect(await actions.addSupportAction(null, fd({ email }))).toMatchObject({ ok: true });
  });

  it('el equipo es una vista de plataforma: deja su evento y un cliente no la ve', async () => {
    await loginOwner();
    await platform.platformTeam();
    expect((await platform.platformAccess()).some((e) => e.view === 'plataforma.equipo')).toBe(true);
    await login('customer_admin');
    await expect(platform.platformTeam()).rejects.toThrow(DENIED);
    expect(await actions.addSupportAction(null, fd({ email: 'test-only-y@soporte.example' }))).toMatchObject({ ok: false, message: DENIED });
  });
});
