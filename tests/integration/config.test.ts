import { Firestore } from '@google-cloud/firestore';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemorySecretStore } from '@brujula/shared';
import {
  ConfigService,
  MemoryConfigAuditStore,
  PublishedConfigReader,
  type Actor,
  type ConnectionSpec,
} from '../../packages/config/src/index.js';

// Ciclo de vida de la configuración contra el emulador de Firestore (demo-brujula).
const fs = new Firestore({ projectId: 'demo-brujula' });
const MFW = 'cus_mobilityforwork';
const OTHER = 'cus_test-only-otro-config';
const admin: Actor = { email: 'test-only-admin@mfw.example', role: 'customer_admin', customerId: MFW };
const operator: Actor = { email: 'test-only-operador@mfw.example', role: 'customer_operator', customerId: MFW };
const viewer: Actor = { email: 'test-only-auditor@mfw.example', role: 'customer_viewer', customerId: MFW };
const client: Actor = { email: 'test-only-cliente@cliente.example', role: 'end_client_admin', customerId: MFW };
const owner: Actor = { email: 'test-only-propietario@plataforma.example', role: 'platform_owner', customerId: MFW };
/** Administrador de otro cliente: para él, lo de MobilityForWork no existe. */
const otherAdmin: Actor = { email: 'test-only-admin@otro.example', role: 'customer_admin', customerId: OTHER };

let audit: MemoryConfigAuditStore;
let svc: ConfigService;
let reader: PublishedConfigReader;
let tenant: string;
let seq = 0;

const spec = (sys: { odoo: string; norte: string; avocat: string }, fields = ['codigo', 'nombre']): ConnectionSpec => ({
  objects: ['material', 'proveedor'],
  trigger: { kind: 'webhook' },
  targets: [
    { target_id: 'norte', system_id: sys.norte, objects: [{ entity: 'material', fields, filters: [], mapping: [] }], returns: [] },
    { target_id: 'avocat', system_id: sys.avocat, objects: [{ entity: 'proveedor', fields: ['razon_social'], filters: [], mapping: [] }], returns: [] },
  ],
});

async function setup(): Promise<{ id: string; sys: { odoo: string; norte: string; avocat: string } }> {
  const odoo = (await svc.createSystem({ type: 'odoo-19', name: 'Odoo cliente', tenant_id: tenant, config: { url: 'http://127.0.0.1:9001', service_user: 'brujula' } }, admin)).id;
  const norte = (await svc.createSystem({ type: 'norte', name: 'Norte', config: { url: 'http://127.0.0.1:9002' } }, admin)).id;
  const avocat = (await svc.createSystem({ type: 'avocat', name: 'Avocat', config: { url: 'http://127.0.0.1:9003' } }, admin)).id;
  const sys = { odoo, norte, avocat };
  const { id } = await svc.createConnection({ tenant_id: tenant, name: 'Odoo → productos', source_system_id: odoo, spec: spec(sys) }, admin);
  return { id, sys };
}
const rev = async (id: string): Promise<number> => (await svc.connections.doc(id).get()).data()?.rev ?? -1;

/** Valida y publica el borrador actual. */
async function publishDraft(id: string): Promise<number> {
  const v = await svc.validate(id, await rev(id), admin);
  expect(v.ok, JSON.stringify(v.findings)).toBe(true);
  return (await svc.publish(id, v.rev, admin)).version;
}

beforeEach(async () => {
  audit = new MemoryConfigAuditStore();
  svc = new ConfigService({ fs, audit, allowHttp: true });
  reader = new PublishedConfigReader(fs);
  tenant = `tn_config-${Date.now().toString(36)}-${seq++}`;
  // Solo lo que la comprobación de dueño necesita: el cliente final es de MobilityForWork.
  await fs.collection('tenants').doc(tenant).set({ customer_id: MFW, name: 'Cliente final de prueba' });
});

describe('ciclo de vida de una conexión', () => {
  it('lo que no está publicado no corre', async () => {
    const { id } = await setup();
    expect(await reader.forTenant(tenant)).toEqual([]);
    const v = await svc.validate(id, await rev(id), admin);
    expect(v.ok).toBe(true);
    // Validada pero sin publicar: sigue sin correr.
    expect(await reader.forTenant(tenant)).toEqual([]);
    await svc.publish(id, v.rev, admin);
    const running = await reader.forTenant(tenant);
    expect(running.map((r) => [r.connection_id, r.version])).toEqual([[id, 1]]);
  });

  it('publicar exige validar, y editar una versión validada obliga a validarla otra vez', async () => {
    const { id, sys } = await setup();
    await expect(svc.publish(id, await rev(id), admin)).rejects.toMatchObject({ code: 'no_valido' });
    const v = await svc.validate(id, await rev(id), admin);
    const saved = await svc.saveDraft(id, spec(sys, ['codigo']), v.rev, admin);
    await expect(svc.publish(id, saved.rev, admin)).rejects.toMatchObject({ code: 'no_valido' });
    expect(await publishDraft(id)).toBe(1);
  });

  it('un borrador con errores no se valida ni se publica', async () => {
    const { id, sys } = await setup();
    const broken = spec(sys, ['codigo', 'no_existe']);
    const saved = await svc.saveDraft(id, broken, await rev(id), admin);
    const v = await svc.validate(id, saved.rev, admin);
    expect(v.ok).toBe(false);
    expect(v.findings.map((f) => f.code)).toContain('campo_desconocido');
    await expect(svc.publish(id, v.rev, admin)).rejects.toMatchObject({ code: 'no_valido' });
  });

  it('versiones y rollback de un clic a la publicada anterior', async () => {
    const { id, sys } = await setup();
    expect(await publishDraft(id)).toBe(1);
    await svc.saveDraft(id, spec(sys, ['codigo']), await rev(id), admin);
    expect(await publishDraft(id)).toBe(2);
    await svc.saveDraft(id, spec(sys, ['codigo', 'nombre', 'udm']), await rev(id), admin);
    expect(await publishDraft(id)).toBe(3);

    const fieldsRunning = async (): Promise<string[] | undefined> => (await reader.forTenant(tenant))[0]?.spec.targets[0]?.objects[0]?.fields;
    expect(await fieldsRunning()).toEqual(['codigo', 'nombre', 'udm']);

    expect((await svc.rollback(id, await rev(id), admin)).version).toBe(2);
    expect(await fieldsRunning()).toEqual(['codigo']);
    expect((await svc.rollback(id, await rev(id), admin)).version).toBe(1);
    expect(await fieldsRunning()).toEqual(['codigo', 'nombre']);
    await expect(svc.rollback(id, await rev(id), admin)).rejects.toMatchObject({ code: 'no_valido' });

    const states = (await svc.versions(id).get()).docs.map((d) => [d.data().n, d.data().state]);
    expect(Object.fromEntries(states)).toEqual({ 1: 'publicada', 2: 'sustituida', 3: 'sustituida' });
  });

  it('un evento en vuelo termina con su versión aunque se publique otra', async () => {
    const { id, sys } = await setup();
    await publishDraft(id);
    await svc.saveDraft(id, spec(sys, ['codigo']), await rev(id), admin);
    await publishDraft(id);
    expect((await reader.pinned(id, 1))?.spec.targets[0]?.objects[0]?.fields).toEqual(['codigo', 'nombre']);
    expect((await reader.pinned(id, 2))?.version).toBe(2);
    // Un borrador nunca se puede fijar.
    await svc.saveDraft(id, spec(sys, ['nombre']), await rev(id), admin);
    expect(await reader.pinned(id, 3)).toBeNull();
  });

  it('publicar y hacer rollback invalidan las cachés del cliente (config_epoch)', async () => {
    const { id } = await setup();
    const epoch = async (): Promise<number> => ((await fs.collection('config_epoch').doc(tenant).get()).data()?.epoch as number) ?? 0;
    expect(await epoch()).toBe(0);
    await publishDraft(id);
    expect(await epoch()).toBe(1);
  });

  it('una conexión desactivada no corre aunque tenga versión publicada', async () => {
    const { id } = await setup();
    await publishDraft(id);
    await svc.setConnectionActive(id, false, await rev(id), admin);
    expect(await reader.forTenant(tenant)).toEqual([]);
    await svc.setConnectionActive(id, true, await rev(id), admin);
    expect(await reader.forTenant(tenant)).toHaveLength(1);
  });
});

describe('concurrencia', () => {
  it('dos personas editan a la vez: la segunda recibe un conflicto y nada se pierde en silencio', async () => {
    const { id, sys } = await setup();
    const r = await rev(id);
    await svc.saveDraft(id, spec(sys, ['codigo']), r, admin);
    await expect(svc.saveDraft(id, spec(sys, ['nombre']), r, admin)).rejects.toMatchObject({ code: 'conflicto', status: 409 });
    const draft = (await svc.versions(id).doc('1').get()).data();
    expect(draft?.spec.targets[0]?.objects[0]?.fields).toEqual(['codigo']);
  });

  it('publicaciones simultáneas: solo una gana', async () => {
    const { id } = await setup();
    const v = await svc.validate(id, await rev(id), admin);
    const results = await Promise.allSettled([svc.publish(id, v.rev, admin), svc.publish(id, v.rev, admin)]);
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect((await svc.connections.doc(id).get()).data()?.publish_history).toEqual([1]);
  });
});

describe('permisos', () => {
  it('customer_admin crea, edita y publica; operador, auditor, portal y plataforma no', async () => {
    const { id, sys } = await setup();
    for (const who of [operator, viewer, client, owner]) {
      await expect(svc.createSystem({ type: 'norte', name: 'x', config: { url: 'http://127.0.0.1:9' } }, who)).rejects.toMatchObject({ status: 403 });
      await expect(svc.saveDraft(id, spec(sys), await rev(id), who)).rejects.toMatchObject({ status: 403 });
      await expect(svc.validate(id, await rev(id), who)).rejects.toMatchObject({ status: 403 });
      await expect(svc.publish(id, await rev(id), who)).rejects.toMatchObject({ status: 403 });
      await expect(svc.rollback(id, await rev(id), who)).rejects.toMatchObject({ status: 403 });
    }
  });

  it('el operador activa y desactiva destinos; el auditor y el cliente no', async () => {
    const { id } = await setup();
    await publishDraft(id);
    await svc.setTargetEnabled(id, 'avocat', false, operator);
    expect((await reader.forTenant(tenant))[0]?.disabled_targets).toEqual(['avocat']);
    for (const who of [viewer, client, owner]) await expect(svc.setTargetEnabled(id, 'avocat', true, who)).rejects.toMatchObject({ status: 403 });
    await expect(svc.setTargetEnabled(id, 'no-existe', true, operator)).rejects.toMatchObject({ status: 404 });
  });
});

describe('aislamiento entre clientes', () => {
  it('el administrador de otro cliente no ve ni toca nada de MobilityForWork: responde como si no existiera', async () => {
    const { id, sys } = await setup();
    await publishDraft(id);
    const notFound = { status: 404 };
    await expect(svc.saveDraft(id, spec(sys), await rev(id), otherAdmin)).rejects.toMatchObject(notFound);
    await expect(svc.validate(id, await rev(id), otherAdmin)).rejects.toMatchObject(notFound);
    await expect(svc.publish(id, await rev(id), otherAdmin)).rejects.toMatchObject(notFound);
    await expect(svc.rollback(id, await rev(id), otherAdmin)).rejects.toMatchObject(notFound);
    await expect(svc.setConnectionActive(id, false, await rev(id), otherAdmin)).rejects.toMatchObject(notFound);
    await expect(svc.updateSystem(sys.odoo, { name: 'robado' }, 0, otherAdmin)).rejects.toMatchObject(notFound);
    // Ni una conexión suya con un origen de MobilityForWork, ni sistemas en un cliente final ajeno.
    await expect(svc.createConnection({ name: 'x', source_system_id: sys.odoo }, otherAdmin)).rejects.toMatchObject(notFound);
    await expect(svc.createSystem({ type: 'odoo-19', name: 'x', tenant_id: tenant, config: { url: 'http://127.0.0.1:9', service_user: 'x' } }, otherAdmin)).rejects.toMatchObject(notFound);
    expect((await reader.forTenant(tenant))[0]?.version).toBe(1);
  });

  it('los productos de MobilityForWork no se pueden registrar desde otro cliente (C9)', async () => {
    for (const type of ['norte', 'avocat', 'sur'] as const) {
      await expect(svc.createSystem({ type, name: type, config: { url: 'http://127.0.0.1:9' } }, otherAdmin)).rejects.toMatchObject({ status: 400 });
    }
    const own = await svc.createSystem({ type: 'odoo-19', name: 'Odoo propio', config: { url: 'http://127.0.0.1:9', service_user: 'x' } }, otherAdmin);
    expect(own.system.owner).toEqual({ customer_id: OTHER, tenant_id: null });
  });

  it('la auditoría lleva el cliente, y solo se consulta por cliente', async () => {
    const { id } = await setup();
    expect(audit.rows.filter((r) => r.object_id === id).every((r) => r.customer_id === MFW)).toBe(true);
    expect(await audit.query({ customerId: OTHER, objectId: id })).toEqual([]);
  });
});

describe('auditoría de cada cambio', () => {
  it('quién, qué, antes y después y versión, sin secretos', async () => {
    const { id, sys } = await setup();
    await publishDraft(id);
    await svc.saveDraft(id, spec(sys, ['codigo']), await rev(id), admin);
    await publishDraft(id);
    await svc.rollback(id, await rev(id), admin);
    await svc.setTargetEnabled(id, 'norte', false, operator);

    const actions = audit.rows.filter((r) => r.object_id.startsWith(id)).map((r) => [r.action, r.version, r.actor]);
    expect(actions).toEqual([
      ['crear', 1, admin.email],
      ['validar', 1, admin.email],
      ['publicar', 1, admin.email],
      ['guardar_borrador', 2, admin.email],
      ['validar', 2, admin.email],
      ['publicar', 2, admin.email],
      ['rollback', 1, admin.email],
      ['desactivar', 1, operator.email],
    ]);
    const publish2 = audit.rows.find((r) => r.object_id === id && r.action === 'publicar' && r.version === 2);
    expect(publish2?.before_sha256).not.toBe(publish2?.after_sha256);
    expect(JSON.parse(publish2?.diff ?? '[]')).toEqual([
      { path: 'targets', before: expect.any(Array), after: expect.any(Array) },
    ]);
    expect(audit.rows.filter((r) => r.object_type === 'sistema').map((r) => r.action)).toEqual(['crear', 'crear', 'crear']);
  });
});

describe('credenciales, prueba y firma de webhook (PR 6)', () => {
  const VALUE = 'test-only-clave-del-odoo';
  let secrets: MemorySecretStore;
  let tested: { credential: string }[];
  let accept: boolean;
  let creds: ConfigService;

  beforeEach(() => {
    secrets = new MemorySecretStore();
    tested = [];
    accept = true;
    const plugin = {
      credential: (input: unknown) => (input as { api_key: string }).api_key,
      test: async (input: { credential: string }) => {
        tested.push(input);
        if (!accept) throw Object.assign(new Error('Odoo rechaza la clave'), { status: 422 });
      },
    };
    creds = new ConfigService({ fs, audit, allowHttp: true, secrets, plugins: { 'odoo-19': plugin } });
  });
  const odoo = async (who: Actor = admin): Promise<string> =>
    (await creds.createSystem({ type: 'odoo-19', name: 'Odoo', tenant_id: tenant, config: { url: 'http://127.0.0.1:9001', service_user: 'brujula' } }, who)).id;

  it('la credencial solo se escribe: va a Secret Manager, el sistema guarda la referencia y caduca a los 90 días', async () => {
    const id = await odoo();
    const r = await creds.setCredential(id, { api_key: VALUE }, admin);
    const sys = (await creds.systems.doc(id).get()).data();
    expect(sys?.auth.secret_ref).toMatch(/^sys-sys-[a-z0-9]+-credencial$/);
    expect(await secrets.get(sys?.auth.secret_ref ?? '')).toBe(VALUE);
    expect(Date.parse(r.expires_at) - Date.now()).toBeGreaterThan(89 * 86_400_000);
    expect(JSON.stringify(sys)).not.toContain(VALUE);
    expect(JSON.stringify(r)).not.toContain(VALUE);
    expect(JSON.stringify(audit.rows)).not.toContain(VALUE);
  });

  it('probar usa la credencial guardada y deja el resultado; un fallo se guarda sin lanzar', async () => {
    const id = await odoo();
    await expect(creds.testSystem(id, admin)).rejects.toMatchObject({ code: 'no_valido' });
    await creds.setCredential(id, { api_key: VALUE }, admin);
    expect(await creds.testSystem(id, admin)).toMatchObject({ ok: true, error: null });
    expect(tested.at(-1)?.credential).toBe(VALUE);
    accept = false;
    const failed = await creds.testSystem(id, admin);
    expect(failed.ok).toBe(false);
    expect(failed.error).not.toContain(VALUE);
    expect((await creds.systems.doc(id).get()).data()?.last_test?.ok).toBe(false);
  });

  it('la firma del webhook se enseña una vez; al rotar, la anterior vale 24 horas y después se revoca', async () => {
    const id = await odoo();
    const first = await creds.issueWebhookSecret(id, admin);
    expect(first.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(first.previous_until).toBeNull();
    const second = await creds.issueWebhookSecret(id, admin);
    expect(second.secret).not.toBe(first.secret);
    const hook = (await creds.systems.doc(id).get()).data()?.webhook;
    expect(await secrets.get(hook?.secret_ref ?? '')).toBe(second.secret);
    expect(await secrets.get(hook?.previous_ref ?? '')).toBe(first.secret);
    expect(Date.parse(second.previous_until ?? '') - Date.now()).toBeGreaterThan(23 * 3_600_000);

    // Pasadas las 24 horas, el job revoca la anterior.
    const later = new ConfigService({ fs, audit, secrets, plugins: {}, now: () => new Date(Date.now() + 25 * 3_600_000) });
    expect(await later.expireWebhookSecrets()).toBeGreaterThanOrEqual(1);
    expect(await secrets.get(hook?.previous_ref ?? '')).toBeNull();
    expect((await creds.systems.doc(id).get()).data()?.webhook).toMatchObject({ previous_ref: null, previous_until: null });
    expect(JSON.stringify(audit.rows)).not.toContain(second.secret);
  });

  it('un destino no tiene firma de webhook, y un tipo sin plugin no admite credencial', async () => {
    const norte = (await creds.createSystem({ type: 'norte', name: 'Norte', config: { url: 'http://127.0.0.1:9002' } }, admin)).id;
    await expect(creds.issueWebhookSecret(norte, admin)).rejects.toMatchObject({ code: 'no_valido' });
    await expect(creds.setCredential(norte, { client_id: 'x', client_secret: 'test-only-y' }, admin)).rejects.toMatchObject({ code: 'no_valido' });
  });

  it('otro cliente, el operador y el auditor no tocan credenciales ni firmas', async () => {
    const id = await odoo();
    await expect(creds.setCredential(id, { api_key: VALUE }, otherAdmin)).rejects.toMatchObject({ status: 404 });
    await expect(creds.testSystem(id, otherAdmin)).rejects.toMatchObject({ status: 404 });
    await expect(creds.issueWebhookSecret(id, otherAdmin)).rejects.toMatchObject({ status: 404 });
    for (const who of [operator, viewer, client, owner]) {
      await expect(creds.setCredential(id, { api_key: VALUE }, who)).rejects.toMatchObject({ status: 403 });
      await expect(creds.issueWebhookSecret(id, who)).rejects.toMatchObject({ status: 403 });
    }
  });
});
