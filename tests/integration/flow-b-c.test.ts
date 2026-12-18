import { buildEnvelope, PubSubBus, createPayloadStore, loadRuntime } from '@brujula/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { material, supplier } from './data.js';
import { sleep, startPlatform, stateOf, statusOf, waitFor, type Platform } from './harness.js';

const A = 'tn_agricola-los-andes';
const B = 'tn_envases-ibericos';
let p: Platform;

const quarantineOf = async (tenant: string, key: string) =>
  (await p.db.quarantine.where('tenant_id', '==', tenant).where('object_key', '==', key).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const lineageOf = async (tenant: string, key: string) => (await p.lineage.query({ tenantId: tenant, limit: 50_000 })).filter((r) => r.object_key === key);

beforeAll(async () => {
  p = await startPlatform();
  await p.saveClient({ id: 1, name: 'Agrícola Los Andes S.A.', vat: '76000123-6', country: 'CL', solutions: ['avocat', 'norte', 'sur'] });
  await p.saveClient({ id: 2, name: 'Envases Ibéricos S.L.', solutions: ['norte'] });
  for (const [t, db] of [[A, 'andes'], [B, 'envases']] as const) {
    await waitFor(`alta de ${t}`, async () => (await stateOf(p, t, 'norte')) === 'activo');
    p.odoo.createDb(db, `test-only-erp-key-${db}`);
    p.odoo.load(db, 'product.product', [material(1, { x_recycled_pct: 40, x_secreto_comercial: 'no compartir' }), material(2)]);
    p.odoo.load(db, 'res.partner', [supplier(1)]);
    await p.connectErp(t, db);
  }
  for (const t of [A, B]) await waitFor(`carga de ${t}`, async () => (await statusOf(p, t)) === 'activo');
});
afterAll(() => p?.stop());

describe('Flujo B: dato maestro', () => {
  it('un cambio en el ERP llega a Norte con los campos del contrato y deja lineage', async () => {
    await p.odoo.save('andes', 'product.product', material(10, { name: 'Uva Red Globe', uom_id: [1, 'Kilogramo'], x_margen: 0.3 }));
    const rec = await waitFor('entrega en Norte', async () => p.norte.record(A, 'material', 'MAT-00010'));
    expect(rec.data).toEqual({ codigo: 'MAT-00010', nombre: 'Uva Red Globe', udm: 'KG', peso_kg: 1.5, categoria: 'General' });
    const rows = await waitFor('lineage', async () => {
      const r = await lineageOf(A, 'MAT-00010');
      return r.some((x) => x.action === 'entrega') ? r : null;
    });
    expect(new Set(rows.map((r) => `${r.component}:${r.action}:${r.result}`))).toEqual(
      new Set(['erp-connector:lectura_erp:ok', 'pipeline:qaqc:ok', 'pipeline:enrutado:ok', 'pipeline:entrega:entregado']),
    );
    expect(new Set(rows.map((r) => r.trace_id)).size).toBe(1);
    expect(p.norte.tenants.get(B)?.objects.get('material')?.has('MAT-00010')).toBe(false);
  });

  it('un proveedor llega a cada producto solo con sus campos', async () => {
    await p.odoo.save('andes', 'res.partner', supplier(50, { vat: '77000456-K', country_code: 'CL', email: 'ventas@proveedor.example' }));
    const inAvocat = await waitFor('Avocat', async () => p.avocat.record(A, 'proveedor', 'PRV-50'));
    const inNorte = await waitFor('Norte', async () => p.norte.record(A, 'proveedor', 'PRV-50'));
    expect(inAvocat.data).toEqual({ razon_social: 'Proveedor 50', id_fiscal: '77000456-K', pais_origen: 'CL' });
    expect(inNorte.data).toEqual({ razon_social: 'Proveedor 50', pais_origen: 'CL' });
  });

  it('la propuesta de mapping no se aplica hasta que alguien la aprueba', async () => {
    expect(p.norte.record(A, 'material', 'MAT-00001')?.data).not.toHaveProperty('envase');
    const m = (await p.db.mapping(A, 'material', 'norte').get()).data();
    expect(m?.fields.find((f) => f.source === 'x_recycled_pct')).toMatchObject({ canonical: 'envase.pct_reciclado', status: 'propuesto', confidence: 81 });
    const res = await p.call('pipeline', `/internal/mappings/${A}_material_norte/decide`, { source: 'x_recycled_pct', decision: 'aprobado', actor: 'op' });
    expect(res.status).toBe(200);
    await p.odoo.save('andes', 'product.product', { id: 1, name: 'Material con envase' });
    const rec = await waitFor('envase en Norte', async () => {
      const r = p.norte.record(A, 'material', 'MAT-00001');
      return r?.data.envase ? r : null;
    });
    expect(rec.data.envase).toEqual({ pct_reciclado: 40 });
    expect(JSON.stringify(rec.data)).not.toContain('no compartir');
  });

  it('si Norte está caído se reintenta y Avocat recibe el dato una sola vez', async () => {
    p.norte.down = true;
    await p.odoo.save('andes', 'res.partner', supplier(51, { vat: '77000456-K', country_code: 'CL' }));
    await waitFor('Avocat', async () => p.avocat.record(A, 'proveedor', 'PRV-51'));
    await sleep(1_500);
    p.norte.down = false;
    await waitFor('Norte al volver', async () => p.norte.record(A, 'proveedor', 'PRV-51'));
    const toAvocat = (await lineageOf(A, 'PRV-51')).filter((r) => r.action === 'entrega' && r.target_system === 'avocat' && r.result === 'entregado');
    expect(toAvocat).toHaveLength(1);
  });

  it('un registro que Norte rechaza va a cuarentena y el resto del lote se entrega', async () => {
    p.norte.rejectKeys.add('MAT-00060');
    await p.odoo.save('andes', 'product.product', material(60));
    const [q] = await waitFor('cuarentena de entrega', async () => {
      const r = await quarantineOf(A, 'MAT-00060');
      return r.length ? r : null;
    });
    expect(q).toMatchObject({ rule_id: 'ENTREGA', product: 'norte', status: 'abierta' });
    p.norte.rejectKeys.clear();
    const res = await p.call('pipeline', `/internal/quarantine/${encodeURIComponent(q?.id ?? '')}/reprocess`, { actor: 'op' });
    expect(res.body).toEqual({ outcome: 'entregado' });
    expect(p.norte.record(A, 'material', 'MAT-00060')).toBeTruthy();
    expect((await quarantineOf(A, 'MAT-00060'))[0]?.status).toBe('resuelta');
  });
});

describe('QAQC Q01–Q09 de punta a punta', () => {
  const publish = async (over: { tenant: string; credential: string; key: string; version: number; raw?: Record<string, unknown> }) => {
    const rt = loadRuntime();
    const bus = new PubSubBus(rt.project, createPayloadStore(rt));
    await bus.publish('data.material', buildEnvelope({
      event_type: 'data.material.changed', customer_id: 'cus_mobilityforwork', tenant_id: over.tenant, object: 'material', object_key: over.key, version: over.version, origin: 'erp',
      payload: { credential_tenant_id: over.credential, load: null, records: [{ source_id: 999, key: over.key, version: over.version, raw: over.raw ?? material(999, { default_code: over.key }) }] },
    }));
    await bus.close();
  };

  it('Q01: un evento con tenant ajeno nunca llega al otro tenant', async () => {
    await publish({ tenant: B, credential: A, key: 'MAT-AJENO', version: 1 });
    const q = await waitFor('cuarentena Q01', async () => (await quarantineOf(A, 'MAT-AJENO'))[0]);
    expect(q).toMatchObject({ rule_id: 'Q01', tenant_id: A });
    expect(await quarantineOf(B, 'MAT-AJENO')).toEqual([]);
    expect(p.norte.record(B, 'material', 'MAT-AJENO')).toBeUndefined();
    expect(p.norte.record(A, 'material', 'MAT-AJENO')).toBeUndefined();
    expect((await p.lineage.query({ actions: ['evento_seguridad'] }))[0]).toMatchObject({ result: 'tenant_mismatch', tenant_id: B });
    const res = await p.call('pipeline', `/internal/quarantine/${encodeURIComponent(q.id)}/reprocess`, { actor: 'op' });
    expect(res.status).toBe(409);
  });

  it.each([
    ['Q02', 'res.partner', supplier(70, { vat: '76000123-1', country_code: 'CL' }), 'PRV-70'],
    ['Q04', 'product.product', material(71, { uom_id: [9, 'Unidad(es)'] }), 'MAT-00071'],
    ['Q05', 'product.product', material(72, { weight: -2.5 }), 'MAT-00072'],
    ['Q06', 'product.product', material(73, { x_recycled_pct: 140 }), 'MAT-00073'],
    ['Q09', 'product.product', material(74, { name: false }), 'MAT-00074'],
  ])('%s va a cuarentena y no se entrega', async (rule, model, record, key) => {
    await p.odoo.save('andes', model, record);
    const q = await waitFor(`cuarentena ${rule}`, async () => (await quarantineOf(A, key))[0]);
    expect(q).toMatchObject({ rule_id: rule, status: 'abierta', product: null });
    expect(p.norte.record(A, model === 'res.partner' ? 'proveedor' : 'material', key)).toBeUndefined();
  });

  it('Q03: sin país queda en cuarentena para Sur y sigue hacia los demás', async () => {
    await p.odoo.save('andes', 'res.partner', supplier(75, { country_code: false }));
    const q = await waitFor('cuarentena Q03', async () => (await quarantineOf(A, 'PRV-75'))[0]);
    expect(q).toMatchObject({ rule_id: 'Q03', product: 'sur' });
    await waitFor('Avocat lo recibe', async () => p.avocat.record(A, 'proveedor', 'PRV-75'));
  });

  it('Q07: la BOM espera a su material y se entrega sola cuando llega', async () => {
    p.odoo.load('andes', 'product.product', [material(81)]);
    p.odoo.load('andes', 'mrp.bom.line', [{ id: 1, product_id: [81, 'x'], product_qty: 2, product_uom_id: [1, 'kg'] }]);
    await p.odoo.save('andes', 'mrp.bom', { id: 1, product_id: [1, 'x'], product_tmpl_id: [1, 'x'], bom_line_ids: [1] });
    const parked = await waitFor('BOM aparcada', async () => (await p.db.parked.where('tenant_id', '==', A).get()).docs[0]);
    expect(parked.data()).toMatchObject({ object: 'bom', document_key: 'MAT-00001', product: 'norte', waits_for: { object: 'material', key: 'MAT-00081' } });

    await sleep(1_100);
    expect((await p.call('pipeline', '/jobs/retry-parked')).body).toEqual({ retried: 1, delivered: 0, expired: 0 });
    await p.odoo.save('andes', 'product.product', material(81, { name: 'Ya existe' }));
    await waitFor('material', async () => p.norte.record(A, 'material', 'MAT-00081'));
    await sleep(1_100);
    expect((await p.call('pipeline', '/jobs/retry-parked')).body).toEqual({ retried: 1, delivered: 1, expired: 0 });
    // La entrega va por `data.delivery`: llega poco después del reintento.
    const bom = await waitFor('BOM entregada', async () => p.norte.record(A, 'bom', 'MAT-00001'));
    expect(bom.data).toEqual({ material_padre: 'MAT-00001', componentes: [{ material: 'MAT-00081', cantidad: 2, udm: 'KG' }] });
    expect((await p.db.parked.get()).size).toBe(0);
  });

  it('Q07: a las 24 h deja de reintentar y alerta', async () => {
    p.odoo.load('andes', 'product.product', [material(82)]);
    p.odoo.load('andes', 'mrp.bom.line', [{ id: 2, product_id: [82, 'x'], product_qty: 1, product_uom_id: [1, 'kg'] }]);
    await p.odoo.save('andes', 'mrp.bom', { id: 2, product_id: [2, 'x'], product_tmpl_id: [2, 'x'], bom_line_ids: [2] });
    const parked = await waitFor('BOM aparcada', async () => (await p.db.parked.get()).docs[0]);
    await parked.ref.update({ expires_at: new Date(Date.now() - 1_000).toISOString(), next_retry_at: new Date().toISOString() });
    expect((await p.call('pipeline', '/jobs/retry-parked')).body).toEqual({ retried: 1, delivered: 0, expired: 1 });
    expect((await parked.ref.get()).data()?.status).toBe('caducado');
  });

  it('Q08: una versión anterior se descarta', async () => {
    const now = Math.floor(Date.now() / 1000);
    await publish({ tenant: A, credential: A, key: 'MAT-VER', version: now, raw: material(999, { default_code: 'MAT-VER', name: 'Nuevo' }) });
    await waitFor('versión nueva', async () => p.norte.record(A, 'material', 'MAT-VER'));
    await publish({ tenant: A, credential: A, key: 'MAT-VER', version: now - 60, raw: material(999, { default_code: 'MAT-VER', name: 'Viejo' }) });
    await waitFor('descarte Q08', async () => (await lineageOf(A, 'MAT-VER')).find((r) => r.result === 'descartado' && r.target_field === 'Q08'));
    expect(p.norte.record(A, 'material', 'MAT-VER')?.data.nombre).toBe('Nuevo');
  });

  it('la corrección propuesta solo se aplica cuando una persona la acepta', async () => {
    const [q] = await quarantineOf(A, 'MAT-00071');
    expect(q?.ai_suggestion).toMatchObject({ confidence: 96, patch: { field: 'udm', value: 'UNIT' } });
    const res = await p.call('pipeline', `/internal/quarantine/${encodeURIComponent(q?.id ?? '')}/reprocess`, { actor: 'op@mfw.example', apply_suggestion: true });
    expect(res.body).toEqual({ outcome: 'entregado' });
    expect(p.norte.record(A, 'material', 'MAT-00071')?.data.udm).toBe('UNIT');
    expect((await quarantineOf(A, 'MAT-00071'))[0]).toMatchObject({ status: 'resuelta', resolved_by: 'op@mfw.example' });
  });

  it('corregir en el ERP también resuelve la cuarentena', async () => {
    await sleep(1_100);
    await p.odoo.save('andes', 'product.product', { id: 72, weight: 2.5 });
    await waitFor('resuelta', async () => (await quarantineOf(A, 'MAT-00072'))[0]?.status === 'resuelta');
    const rec = await waitFor('entrega corregida', async () => (p.norte.record(A, 'material', 'MAT-00072')?.data.peso_kg === 2.5 ? true : null));
    expect(rec).toBe(true);
  });
});

describe('Flujo C: retorno de resultados', () => {
  it('la huella de Norte se escribe en x_brujula_* y su eco no genera otro envío', async () => {
    const batches = p.norte.batches.length;
    expect(await p.norte.sendFootprint(A, 'MAT-00002', { kg_co2e: 3.6, calculado_en: '2026-12-13T10:24:08.000Z' }, 7)).toBe(202);
    const rec = await waitFor('escritura en el ERP', async () => {
      const r = p.odoo.get('andes', 'product.product', 2);
      return r?.x_brujula_version === 7 ? r : null;
    });
    expect(rec).toMatchObject({ x_brujula_kg_co2e: 3.6, x_brujula_calculado_en: '2026-12-13 10:24:08', name: 'Material 2', weight: 1.5 });

    const echo = await waitFor('aviso del eco', async () => p.odoo.notices.find((n) => n.db === 'andes' && n.body.id === 2 && n.body.origin === 'brujula'));
    expect(echo).toMatchObject({ db: 'andes', body: { model: 'product.product', id: 2, origin: 'brujula' }, status: 202 });
    await waitFor('eco descartado', async () => (await p.lineage.query({ tenantId: A, results: ['eco_descartado'] })).length === 1);
    await sleep(800);
    expect(p.norte.batches.length).toBe(batches);
  });

  it('aunque el eco llegue sin marcar, el contenido no cambió y no se reenvía', async () => {
    const batches = p.norte.batches.length;
    const write_date = new Date().toISOString().slice(0, 19).replace('T', ' ');
    p.odoo.load('andes', 'product.product', [{ ...p.odoo.get('andes', 'product.product', 1), id: 1, write_date, x_brujula_kg_co2e: 1 }]);
    await p.odoo.notify('andes', { model: 'product.product', id: 1, write_date, action: 'write' });
    await waitFor('procesado sin cambios', async () => (await lineageOf(A, 'MAT-00001')).some((r) => r.object === 'material' && r.result === 'sin_cambios'));
    expect(p.norte.batches.length).toBe(batches);
    p.odoo.load('andes', 'product.product', [material(1)]);
  });

  it('un resultado repetido o antiguo no se vuelve a escribir', async () => {
    const writes = p.odoo.calls.get('product.product/write');
    await p.norte.sendFootprint(A, 'MAT-00002', { kg_co2e: 99 }, 6);
    await waitFor('descartado', async () => (await lineageOf(A, 'MAT-00002')).some((r) => r.object === 'huella' && r.result === 'descartado'));
    expect(p.odoo.calls.get('product.product/write')).toBe(writes);
  });

  it('una huella inválida va a cuarentena y no toca el ERP', async () => {
    await p.norte.sendFootprint(A, 'MAT-00001', { kg_co2e: -1 });
    await waitFor('cuarentena de huella', async () => (await quarantineOf(A, 'MAT-00001')).find((q) => q.object === 'huella'));
    expect(p.odoo.get('andes', 'product.product', 1)).not.toHaveProperty('x_brujula_kg_co2e');
  });
});
