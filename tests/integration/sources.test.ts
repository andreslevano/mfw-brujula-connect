import { MFW_CUSTOMER_ID } from '@brujula/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { material } from './data.js';
import { local, TEST_PORTS } from '../../dev/config.js';
import { startPlatform, stateOf, waitFor, type Platform } from './harness.js';

/** Orígenes configurados por el cliente (plan, PR 7): de la consola al producto, sin la conexión ERP de la v1. */
const A = 'tn_agricola-los-andes';
const DB = 'fuente';
const odooUrl = `${local(TEST_PORTS.odoo)}/${DB}`;
const KEY = 'test-only-erp-key-fuente';
let p: Platform;
let systemId: string;
let secret: string;
let connectionId: string;
const admin = { email: 'test-only-admin@mfw.example', role: 'customer_admin', customer_id: MFW_CUSTOMER_ID };
const ingress = (): string => local(TEST_PORTS.ingress);


beforeAll(async () => {
  p = await startPlatform();
  await p.saveClient({ id: 1, name: 'Agrícola Los Andes S.A.', vat: '76000123-6', country: 'CL', solutions: ['avocat', 'norte'] });
  await waitFor('alta', async () => (await stateOf(p, A, 'norte')) === 'activo');
  p.odoo.createDb(DB, KEY);

  // Lo que hace el administrador desde la consola: añadir el sistema, guardar la credencial, probar y generar la firma.
  const created = await p.call('orchestrator', '/internal/config/systems', {
    actor: admin, type: 'odoo-19', name: 'Odoo de pruebas', tenant_id: A, config: { url: odooUrl, service_user: 'brujula-service' },
  });
  expect(created.status).toBe(200);
  systemId = String(created.body.id);
  expect((await p.call('orchestrator', `/internal/config/systems/${systemId}/credential`, { actor: admin, credential: { api_key: KEY } })).status).toBe(200);
  expect((await p.call('orchestrator', `/internal/config/systems/${systemId}/test`, { actor: admin })).body).toMatchObject({ ok: true });
  const issued = await p.call('orchestrator', `/internal/config/systems/${systemId}/webhook-secret`, { actor: admin });
  secret = String(issued.body.secret);
  p.odoo.setWebhook(DB, { url: `${ingress()}/hooks/source/${systemId}`, secret });
});
afterAll(() => p?.stop());

describe('origen configurado desde la consola', () => {
  it('sin una conexión publicada, lo que llega no se entrega a nada', async () => {
    await p.odoo.save(DB, 'product.product', material(30, { name: 'Sin conexión' }));
    await waitFor('sin destino', async () =>
      (await p.lineage.query({ tenantId: A, limit: 50_000 })).find((r) => r.object_key === 'MAT-00030' && r.result === 'sin_destino'));
    expect(p.norte.record(A, 'material', 'MAT-00030')).toBeFalsy();
  });

  it('con la conexión publicada, llega a Norte solo con sus campos, leído con la credencial del sistema', async () => {
    const norte = await p.call('orchestrator', '/internal/config/systems', { actor: admin, type: 'norte', name: 'Norte', config: { url: local(TEST_PORTS.norte) } });
    const conn = await p.call('orchestrator', '/internal/config/connections', { actor: admin, tenant_id: A, name: 'Odoo → Norte', source_system_id: systemId });
    expect(conn.status, JSON.stringify(conn.body)).toBe(200);
    connectionId = String(conn.body.id);
    const spec = {
      objects: ['material'],
      trigger: { kind: 'webhook' },
      targets: [{
        target_id: 'norte', system_id: String(norte.body.id), returns: [],
        objects: [{ entity: 'material', fields: ['codigo', 'nombre', 'udm', 'peso_kg'], filters: [{ field: 'nombre', op: 'ne', value: 'No enviar' }], mapping: [] }],
      }],
    };
    const draft = await p.call('orchestrator', `/internal/config/connections/${connectionId}/draft`, { actor: admin, rev: 0, spec });
    expect(draft.status, JSON.stringify(draft.body)).toBe(200);
    const valid = await p.call('orchestrator', `/internal/config/connections/${connectionId}/validate`, { actor: admin, rev: draft.body.rev });
    expect(valid.body.ok, JSON.stringify(valid.body.findings)).toBe(true);
    expect((await p.call('orchestrator', `/internal/config/connections/${connectionId}/publish`, { actor: admin, rev: valid.body.rev })).status).toBe(200);

    await p.odoo.save(DB, 'product.product', material(31, { name: 'Palta Hass', categ_id: [1, 'Fruta'] }));
    const rec = await waitFor('entrega en Norte', async () => p.norte.record(A, 'material', 'MAT-00031'));
    // `categoria` está en el contrato de Norte pero no en el de la conexión: no sale.
    expect(rec.data).toEqual({ codigo: 'MAT-00031', nombre: 'Palta Hass', udm: 'KG', peso_kg: 1.5 });
    const rows = (await p.lineage.query({ tenantId: A, limit: 50_000 })).filter((r) => r.object_key === 'MAT-00031');
    expect(rows.some((r) => r.component === 'erp-connector' && r.action === 'lectura_erp' && r.result === 'ok')).toBe(true);
    expect(rows.find((r) => r.action === 'enrutado' && r.result === 'ok')?.target_field).toContain(`${connectionId} v1`);
    // No hizo falta la conexión ERP de la v1.
    expect((await p.db.erpConnection(A).get()).exists).toBe(false);
  });

  it('lo que no cumple los filtros de la conexión no sale', async () => {
    await p.odoo.save(DB, 'product.product', material(35, { name: 'No enviar' }));
    await waitFor('filtrado', async () =>
      (await p.lineage.query({ tenantId: A, limit: 50_000 })).find((r) => r.object_key === 'MAT-00035' && r.result === 'filtrado'));
    expect(p.norte.record(A, 'material', 'MAT-00035')).toBeFalsy();
  });

  it('un evento en vuelo se entrega con la versión con la que entró, aunque se publique otra', async () => {
    p.norte.down = true;
    await p.odoo.save(DB, 'product.product', material(36, { name: 'En vuelo' }));
    await waitFor('primer intento fallido', async () =>
      (await p.lineage.query({ tenantId: A, limit: 50_000 })).find((r) => r.object_key === 'MAT-00036' && r.action === 'entrega' && r.result === 'error'));
    // v2: solo código y nombre.
    const cur = (await p.db.fs.collection('connections').doc(connectionId).get()).data() as { rev: number };
    const v1 = (await p.db.fs.collection('connections').doc(connectionId).collection('versions').doc('1').get()).data() as { spec: { targets: { objects: { fields: string[] }[] }[] } };
    const spec2 = structuredClone(v1.spec);
    const target = spec2.targets[0]?.objects[0];
    if (!target) throw new Error('La v1 no tiene el objeto esperado');
    target.fields = ['codigo', 'nombre'];
    const d2 = await p.call('orchestrator', `/internal/config/connections/${connectionId}/draft`, { actor: admin, rev: cur.rev, spec: spec2 });
    const v2 = await p.call('orchestrator', `/internal/config/connections/${connectionId}/validate`, { actor: admin, rev: d2.body.rev });
    expect((await p.call('orchestrator', `/internal/config/connections/${connectionId}/publish`, { actor: admin, rev: v2.body.rev })).body).toMatchObject({ version: 2 });
    p.norte.down = false;
    const rec = await waitFor('entrega tras el reintento', async () => p.norte.record(A, 'material', 'MAT-00036'), 90_000);
    expect(rec.data).toEqual({ codigo: 'MAT-00036', nombre: 'En vuelo', udm: 'KG', peso_kg: 1.5 });
    // Lo siguiente ya usa la v2.
    await p.odoo.save(DB, 'product.product', material(37, { name: 'Con la v2' }));
    const next = await waitFor('entrega con la v2', async () => p.norte.record(A, 'material', 'MAT-00037'));
    expect(next.data).toEqual({ codigo: 'MAT-00037', nombre: 'Con la v2' });
  }, 120_000);

  it('tras rotar la firma, la anterior vale durante el solape y la nueva también', async () => {
    const rotated = await p.call('orchestrator', `/internal/config/systems/${systemId}/webhook-secret`, { actor: admin });
    expect(rotated.body.previous_until).toBeTruthy();
    await new Promise((r) => setTimeout(r, 1_100)); // caché de sistemas en local: 1 s
    await p.odoo.save(DB, 'product.product', material(32));
    await waitFor('con la firma anterior', async () => p.norte.record(A, 'material', 'MAT-00032'));
    p.odoo.setWebhook(DB, { url: `${ingress()}/hooks/source/${systemId}`, secret: String(rotated.body.secret) });
    await p.odoo.save(DB, 'product.product', material(33));
    await waitFor('con la nueva', async () => p.norte.record(A, 'material', 'MAT-00033'));
  });

  it('sin credencial el aviso se descarta y queda en el lineage, sin leer nada', async () => {
    const other = await p.call('orchestrator', '/internal/config/systems', {
      actor: admin, type: 'odoo-19', name: 'Sin credencial', tenant_id: A, config: { url: odooUrl, service_user: 'brujula-service' },
    });
    const id = String(other.body.id);
    const s = await p.call('orchestrator', `/internal/config/systems/${id}/webhook-secret`, { actor: admin });
    p.odoo.setWebhook(DB, { url: `${ingress()}/hooks/source/${id}`, secret: String(s.body.secret) });
    await p.odoo.save(DB, 'product.product', material(34));
    await waitFor('descarte', async () =>
      (await p.lineage.query({ tenantId: A, limit: 50_000 })).find((r) => r.object_key === '34' && r.result === 'sin_credencial'));
    p.odoo.setWebhook(DB, { url: `${ingress()}/hooks/source/${systemId}`, secret });
  });

  it('la muestra del origen enmascara los campos propios y solo se da a su cliente y cliente final', async () => {
    await p.odoo.save(DB, 'product.product', material(40, { name: 'Con envase', x_packaging_material: 'PET', x_recycled_pct: 30 }));
    const sample = await p.call('erp-connector', `/internal/systems/${systemId}/sample`, { customer_id: MFW_CUSTOMER_ID, tenant_id: A, entity: 'material', limit: 3 });
    expect(sample.status, JSON.stringify(sample.body)).toBe(200);
    const body = sample.body as { samples: Record<string, unknown>; records: unknown[] };
    expect(Object.keys(body.samples)).toEqual(expect.arrayContaining(['x_packaging_material', 'x_recycled_pct']));
    expect(JSON.stringify(body.samples)).not.toContain('PET');
    expect(body.records.length).toBeGreaterThan(0);
    const foreign = await p.call('erp-connector', `/internal/systems/${systemId}/sample`, { customer_id: 'cus_test-only-ajeno', tenant_id: A, entity: 'material' });
    expect(foreign.status).toBe(404);
    const otherTenant = await p.call('erp-connector', `/internal/systems/${systemId}/sample`, { customer_id: MFW_CUSTOMER_ID, tenant_id: 'tn_bodega-uno', entity: 'material' });
    expect(otherTenant.status).toBe(404);
  });

  it('la IA propone hacia lo que aceptan los destinos, y lo poco seguro queda por decidir', async () => {
    const r = await p.call('pipeline', '/internal/mappings/propose', {
      entity: 'material', samples: { x_packaging_material: 'Xxx', x_recycled_pct: 0, x_brujula_estado: 'x' }, products: ['norte'], taken: [],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.proposals).toEqual(expect.arrayContaining([
      { source: 'x_packaging_material', canonical: 'envase.material', confidence: 88, status: 'propuesto' },
      { source: 'x_recycled_pct', canonical: 'envase.pct_reciclado', confidence: 81, status: 'propuesto' },
    ]));
    expect(JSON.stringify(r.body)).not.toContain('x_brujula_');
    // Avocat no acepta envase: nada que proponerle.
    expect((await p.call('pipeline', '/internal/mappings/propose', { entity: 'material', samples: { x_packaging_material: 'Xxx' }, products: ['avocat'] })).body.proposals).toEqual([]);
  });

  it('con el mapping aprobado en la conexión, el campo propio se lee del origen y llega a Norte; lo rechazado no', async () => {
    const cur = (await p.db.fs.collection('connections').doc(connectionId).get()).data() as { rev: number; published_version: number };
    const pub = (await p.db.fs.collection('connections').doc(connectionId).collection('versions').doc(String(cur.published_version)).get()).data() as {
      spec: { targets: { objects: { fields: string[]; mapping: unknown[] }[] }[] };
    };
    const spec = structuredClone(pub.spec);
    const obj = spec.targets[0]?.objects[0];
    if (!obj) throw new Error('Falta el objeto');
    obj.fields = ['codigo', 'nombre', 'envase'];
    obj.mapping = [
      { source: 'x_packaging_material', canonical: 'envase.material', status: 'aprobado', confidence: 88, decided_by: admin.email },
      { source: 'x_recycled_pct', canonical: 'envase.pct_reciclado', status: 'rechazado', confidence: 81, decided_by: admin.email },
    ];
    const d = await p.call('orchestrator', `/internal/config/connections/${connectionId}/draft`, { actor: admin, rev: cur.rev, spec });
    const v = await p.call('orchestrator', `/internal/config/connections/${connectionId}/validate`, { actor: admin, rev: d.body.rev });
    expect(v.body.ok, JSON.stringify(v.body.findings)).toBe(true);
    expect((await p.call('orchestrator', `/internal/config/connections/${connectionId}/publish`, { actor: admin, rev: v.body.rev })).status).toBe(200);

    await p.odoo.save(DB, 'product.product', material(41, { name: 'Envase PET', x_packaging_material: 'PET', x_recycled_pct: 30 }));
    const rec = await waitFor('entrega con envase', async () => p.norte.record(A, 'material', 'MAT-00041'));
    expect(rec.data).toEqual({ codigo: 'MAT-00041', nombre: 'Envase PET', envase: { material: 'PET' } });
  });

  it('la simulación dice qué pasaría en cada destino, sin valores y sin entregar nada', async () => {
    const norteId = String((await p.db.fs.collection('systems').where('type', '==', 'norte').limit(1).get()).docs[0]?.id);
    const before = p.norte.batches.length;
    const raw = (id: number, over: Record<string, unknown>) => ({
      source_id: id, key: `MAT-SIM-${id}`, version: 1,
      raw: { ...material(900 + id, { default_code: `MAT-SIM-${id}`, name: `Simulado ${id}`, write_date: '2026-12-18 10:00:00' }), ...over },
    });
    const body = {
      customer_id: MFW_CUSTOMER_ID, tenant_id: A, entity: 'material',
      records: [raw(1, {}), raw(2, { name: 'No enviar' }), raw(3, { x_recycled_pct: 130 })],
      targets: [{
        target_id: 'norte', system_id: norteId, fields: ['codigo', 'nombre', 'envase'],
        filters: [{ field: 'nombre', op: 'ne', value: 'No enviar' }],
        mapping: [{ source: 'x_recycled_pct', canonical: 'envase.pct_reciclado', status: 'aprobado' }],
      }],
    };
    const r = await p.call('pipeline', '/internal/simulate', body);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    type SimRow = { targets: { outcome: string; cause: string | null; fields: string[] }[] };
    const [ok, filtered, quarantined] = (r.body as { rows: SimRow[] }).rows;
    // Sin valor en el origen, el campo aprobado sale vacío, como en una entrega real.
    expect(ok?.targets[0]).toMatchObject({ outcome: 'se_envia', fields: ['codigo', 'nombre', 'envase.pct_reciclado'] });
    expect(filtered?.targets[0]).toMatchObject({ outcome: 'filtrado', fields: [] });
    expect(quarantined?.targets[0]).toMatchObject({ outcome: 'cuarentena', cause: 'Valor fuera de rango' });
    expect(JSON.stringify(r.body)).not.toContain('Simulado');
    expect(p.norte.batches.length).toBe(before);
    expect((await p.lineage.query({ tenantId: A, limit: 50_000 })).some((x) => x.object_key?.startsWith('MAT-SIM-'))).toBe(false);
    // Un destino o un cliente final de otro cliente: como si no existiera.
    expect((await p.call('pipeline', '/internal/simulate', { ...body, customer_id: 'cus_test-only-ajeno' })).status).toBe(404);
  });

  it('nada de la credencial ni de la firma en los logs', async () => {
    const { readFile } = await import('node:fs/promises');
    const logs = await readFile(p.logFile, 'utf8');
    expect(logs).not.toContain(KEY);
    expect(logs).not.toContain(secret);
  });
});
