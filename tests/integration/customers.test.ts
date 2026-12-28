import { readFile } from 'node:fs/promises';
import {
  buildEnvelope,
  createPayloadStore,
  loadRuntime,
  MFW_CUSTOMER_ID,
  migrateToCustomers,
  PubSubBus,
  secretNames,
  signedHeaders,
  type Topic,
} from '@brujula/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FAKE, local, TEST_PORTS } from '../../dev/config.js';
import { material } from './data.js';
import { startPlatform, stateOf, statusOf, waitFor, type Platform } from './harness.js';

/**
 * Aislamiento entre clientes (ADR 0026, regla 13). Dos clientes: MobilityForWork, con un cliente final que pasa por
 * los flujos reales, y otro con un cliente final creado a mano (su alta llega con el runtime, en el PR 7).
 */
const A = 'tn_cliente-a';
const OTHER = 'cus_test-only-ajeno';
const B = 'tn_test-only-ajeno-uno';

let p: Platform;
let bus: PubSubBus;

const logLines = async (): Promise<Record<string, unknown>[]> =>
  (await readFile(p.logFile, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);

beforeAll(async () => {
  p = await startPlatform();
  const rt = loadRuntime();
  bus = new PubSubBus(rt.project, createPayloadStore(rt));
  await p.saveClient({ id: 1, name: 'Cliente A', solutions: ['norte'] });
  await waitFor('alta', async () => (await stateOf(p, A, 'norte')) === 'activo');
  p.odoo.createDb('a', FAKE.erpKey('a'));
  p.odoo.load('a', 'product.product', [material(1)]);
  await p.connectErp(A, 'a');
  await waitFor('carga', async () => (await statusOf(p, A)) === 'activo');

  const now = new Date().toISOString();
  await p.db.customer(OTHER).set({
    name: 'Cliente ajeno', slug: 'test-only-ajeno', status: 'activo', idp_tenant_id: null, provisioning: false, invite_scope: 'cualquiera', auto_join: false, created_at: now, updated_at: now,
  });
  await p.db.tenant(B).set({
    customer_id: OTHER, name: 'Ajeno Uno', tax_id: 'B00000000', country: 'ES', admin_email: null, odoo_mfw_partner_id: 900_001,
    idp_tenant_id: null, status: 'activo', contracted: ['norte'], created_at: now, updated_at: now,
    baja_started_at: null, baja_completed_at: null, sessions_revoked_at: null, erp_disabled_at: null, routing: null, routing_check: null,
  });
});
afterAll(() => p?.stop());

describe('aislamiento entre clientes', () => {
  it('la migración es idempotente: el cliente MobilityForWork existe y una segunda pasada no cambia nada', async () => {
    expect((await p.db.customer(MFW_CUSTOMER_ID).get()).data()).toMatchObject({ slug: 'mobilityforwork', status: 'activo' });
    const again = await migrateToCustomers(p.db);
    expect(again.created).toBe(false);
    expect(Object.values(again.backfilled).every((n) => n === 0)).toBe(true);
  });

  it('todo lo que escriben los flujos de MobilityForWork lleva su customer_id, guardado y no por defecto', async () => {
    for (const name of ['tenants', 'record_state', 'writeback_state', 'tasks', 'quarantine', 'parked', 'mappings']) {
      const docs = (await p.db.fs.collection(name).get()).docs.filter((d) => d.get('tenant_id') === A || d.id === A);
      for (const d of docs) expect(d.get('customer_id'), `${name}/${d.id}`).toBe(MFW_CUSTOMER_ID);
    }
    expect((await p.db.fs.collection('record_state').where('tenant_id', '==', A).get()).size).toBeGreaterThan(0);
    const rows = await p.lineage.query({ tenantId: A, limit: 1_000 });
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.customer_id, `${r.component}/${r.action}`).toBe(MFW_CUSTOMER_ID);
  });

  it('un evento con una pareja cliente–cliente final que no corresponde se descarta en cada consumidor', async () => {
    const foreign = { customer_id: OTHER, tenant_id: A, origin: 'erp' as const, version: 99 };
    const events: { topic: Topic; event: ReturnType<typeof buildEnvelope> }[] = [
      {
        topic: 'data.erp.changed',
        event: buildEnvelope({ ...foreign, event_type: 'data.erp.changed', object: 'material', object_key: '1',
          payload: { model: 'product.product', id: 1, write_date: '2026-12-16 10:00:00', action: 'write', tenant_id: A } }),
      },
      {
        topic: 'data.material',
        event: buildEnvelope({ ...foreign, event_type: 'data.material.changed', object: 'material', object_key: 'MAT-AJENO',
          payload: { credential_tenant_id: A, load: null, records: [{ source_id: 77, key: 'MAT-AJENO', version: 99, raw: material(77, { default_code: 'MAT-AJENO' }) }] } }),
      },
      {
        topic: 'data.resultado',
        event: buildEnvelope({ ...foreign, origin: 'product:norte', event_type: 'data.resultado.changed', object: 'huella', object_key: 'MAT-00001',
          payload: { kg_co2e: 1 } }),
      },
      {
        topic: 'data.writeback',
        event: buildEnvelope({ ...foreign, origin: 'product:norte', event_type: 'data.writeback.requested', object: 'huella', object_key: 'MAT-00001',
          payload: { credential_tenant_id: A, model: 'product.product', key: 'MAT-00001', source_id: 1, vals: { x_brujula_huella_kg: 1 } } }),
      },
    ];
    for (const { topic, event } of events) await bus.publish(topic, event);
    // Un customer_id que ni siquiera es válido no llega a publicarse.
    const malformed = { ...(events[1] as (typeof events)[number]).event, customer_id: 'otro' };
    await expect(bus.publish('data.material', malformed)).rejects.toThrow(/customer_id no válido/);

    const ids = new Set(events.map((e) => e.event.event_id));
    await waitFor('eventos de seguridad', async () => {
      const seen = (await logLines()).filter((l) => l.alert === 'security_event' && l.code === 'cliente_ajeno' && ids.has(String(l.event_id)));
      return new Set(seen.map((l) => l.event_id)).size === ids.size;
    });
    // Nada se procesó: ni estado del registro, ni escritura en Odoo, ni filas de lineage de esos eventos.
    expect((await p.db.recordState(A, 'material', 'MAT-AJENO').get()).exists).toBe(false);
    expect(p.odoo.get('a', 'product.product', 1)).not.toHaveProperty('x_brujula_huella_kg');
    const rows = await p.lineage.query({ tenantId: A, limit: 5_000 });
    expect(rows.filter((r) => ids.has(r.event_id ?? ''))).toEqual([]);
  });

  it('el orquestador no toca un cliente final de otro cliente aunque el aviso de control lo nombre', async () => {
    const event = buildEnvelope({
      customer_id: OTHER, tenant_id: 'tn_odoo-mfw-partner-1', event_type: 'control.cliente.changed', object: 'cliente', object_key: '1',
      version: 1, origin: 'odoo_mfw', payload: { id: 1, model: 'res.partner', write_date: '2026-12-16 10:00:00', action: 'write' },
    });
    const before = (await p.db.tenant(A).get()).data()?.updated_at;
    await bus.publish('control.cliente', event);
    await waitFor('evento de seguridad del orquestador', async () =>
      (await logLines()).some((l) => l.alert === 'security_event' && l.code === 'cliente_ajeno' && l.tenant_id === A && l.customer_id === OTHER));
    expect((await p.db.tenant(A).get()).data()?.updated_at).toBe(before);
  });

  it('ingress toma el cliente del registro, no del cuerpo: el aviso de B lleva el cliente de B en cada salto', async () => {
    const secret = 'test-only-secret-ajeno';
    await p.secrets.set(secretNames.erpWebhook(B), secret);
    const body = JSON.stringify({ model: 'product.product', id: 3, write_date: '2026-12-16 10:00:00', action: 'write', customer_id: MFW_CUSTOMER_ID });
    // `customer_id` no es un campo del aviso: con él, el cuerpo no es válido y no se publica nada.
    const bad = await fetch(`${local(TEST_PORTS.ingress)}/hooks/erp/${B}`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...signedHeaders(secret, body) }, body,
    });
    expect(bad.status).toBe(400);

    const ok = JSON.stringify({ model: 'product.product', id: 3, write_date: '2026-12-16 10:00:00', action: 'write' });
    const res = await fetch(`${local(TEST_PORTS.ingress)}/hooks/erp/${B}`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...signedHeaders(secret, ok) }, body: ok,
    });
    expect(res.status).toBe(202);
    // Sin conexión ERP, el conector lo descarta: llegó a él, la pareja era correcta.
    const rows = await waitFor('lectura descartada', async () => {
      const r = await p.lineage.query({ tenantId: B, limit: 100 });
      return r.some((x) => x.component === 'erp-connector') ? r : null;
    });
    expect(rows.map((r) => [r.component, r.customer_id])).toEqual(expect.arrayContaining([['ingress', OTHER], ['erp-connector', OTHER]]));
    for (const r of rows) expect(r.customer_id).toBe(OTHER);
  });

  it('las consultas de lineage por cliente no se cruzan', async () => {
    const mine = await p.lineage.query({ customerId: MFW_CUSTOMER_ID, limit: 5_000 });
    const theirs = await p.lineage.query({ customerId: OTHER, limit: 5_000 });
    expect(mine.length).toBeGreaterThan(0);
    expect(theirs.length).toBeGreaterThan(0);
    expect(mine.some((r) => r.tenant_id === B)).toBe(false);
    expect(theirs.every((r) => r.tenant_id === B)).toBe(true);
    // B no tiene entregas: sus estadísticas no cuentan las de MobilityForWork.
    const since = new Date(Date.now() - 3_600_000).toISOString();
    const [mfw, other] = await Promise.all([p.lineage.stats(since, MFW_CUSTOMER_ID), p.lineage.stats(since, OTHER)]);
    expect(mfw.deliveries).toBeGreaterThan(0);
    expect(other.deliveries).toBe(0);
  });
});
