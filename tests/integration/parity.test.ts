import { MFW_CUSTOMER_ID } from '@brujula/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { local, TEST_PORTS } from '../../dev/config.js';
import { material, supplier } from './data.js';
import { startPlatform, stateOf, statusOf, waitFor, type Platform } from './harness.js';

/** Paridad con la v1 (plan, PR 8): un cliente final que ya funciona pasa a una conexión solo si entrega lo mismo. */
const A = 'tn_agricola-los-andes';
const DB = 'paridad';
const admin = { email: 'test-only-admin@mfw.example', role: 'customer_admin', customer_id: MFW_CUSTOMER_ID };
const stranger = { email: 'test-only-ajeno@x.example', role: 'customer_admin', customer_id: 'cus_test-only-ajeno' };
let p: Platform;
let connectionId: string;

type Spec = { targets: { target_id: string; objects: { entity: string; fields: string[]; filters: unknown[]; mapping: { source: string; status: string }[] }[] }[] };
const conn = async () => (await p.db.fs.collection('connections').doc(connectionId).get()).data() as { rev: number; published_version: number };
const versionSpec = async (n: number) => ((await p.db.fs.collection('connections').doc(connectionId).collection('versions').doc(String(n)).get()).data() as { spec: Spec }).spec;

async function publish(spec: Spec): Promise<number> {
  const d = await p.call('orchestrator', `/internal/config/connections/${connectionId}/draft`, { actor: admin, rev: (await conn()).rev, spec });
  expect(d.status, JSON.stringify(d.body)).toBe(200);
  const v = await p.call('orchestrator', `/internal/config/connections/${connectionId}/validate`, { actor: admin, rev: d.body.rev });
  expect(v.body.ok, JSON.stringify(v.body.findings)).toBe(true);
  const pub = await p.call('orchestrator', `/internal/config/connections/${connectionId}/publish`, { actor: admin, rev: v.body.rev });
  expect(pub.status).toBe(200);
  return Number(pub.body.version);
}

/** Lo que hace la consola: muestras con la conexión ERP de la v1, y el pipeline compara. */
async function parity(customer = MFW_CUSTOMER_ID) {
  const samples: Record<string, unknown[]> = {};
  for (const entity of ['material', 'proveedor']) {
    const r = await p.call('erp-connector', `/internal/tenants/${A}/erp-connection/sample`, { customer_id: MFW_CUSTOMER_ID, entity, limit: 20 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    samples[entity] = (r.body as { records: unknown[] }).records;
  }
  return p.call('pipeline', '/internal/parity', { actor: admin.email, customer_id: customer, tenant_id: A, connection_id: connectionId, samples });
}
const routing = (connection_id: string | null, actor = admin) => p.call('orchestrator', `/internal/config/tenants/${A}/routing`, { actor, connection_id });

beforeAll(async () => {
  p = await startPlatform();
  await p.saveClient({ id: 1, name: 'Agrícola Los Andes S.A.', vat: '76000123-6', country: 'CL', solutions: ['avocat', 'norte'] });
  await waitFor('alta', async () => (await stateOf(p, A, 'norte')) === 'activo' && (await stateOf(p, A, 'avocat')) === 'activo');
  p.odoo.createDb(DB, `test-only-erp-key-${DB}`);
  p.odoo.load(DB, 'product.product', [material(1, { x_recycled_pct: 40 }), material(2, { x_recycled_pct: 10 }), material(3)]);
  p.odoo.load(DB, 'res.partner', [supplier(1), supplier(2)]);
  await p.connectErp(A, DB);
  await waitFor('carga inicial', async () => (await statusOf(p, A)) === 'activo');
  // Un campo propio aprobado en la v1: la conexión equivalente tiene que traerlo.
  expect((await p.call('pipeline', `/internal/mappings/${A}_material_norte/decide`, { source: 'x_recycled_pct', decision: 'aprobado', actor: 'op' })).status).toBe(200);
  for (const type of ['avocat', 'norte']) {
    expect((await p.call('orchestrator', '/internal/config/systems', { actor: admin, type, name: type === 'norte' ? 'Norte' : 'Avocat', config: { url: local(TEST_PORTS[type as 'norte']) } })).status).toBe(200);
  }
});
afterAll(() => p?.stop());

describe('paridad con la v1', () => {
  it('la conexión equivalente: Avocat y Norte con su contrato entero, sin filtros y con el mapping aprobado', async () => {
    const r = await p.call('orchestrator', `/internal/config/tenants/${A}/v1-template`, { actor: admin });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    connectionId = String(r.body.id);
    const spec = await versionSpec(1);
    expect(spec.targets.map((t) => t.target_id).sort()).toEqual(['avocat', 'norte']);
    const mat = spec.targets.find((t) => t.target_id === 'norte')?.objects.find((o) => o.entity === 'material');
    expect(mat?.fields).toEqual(['codigo', 'nombre', 'udm', 'peso_kg', 'categoria', 'envase']);
    expect(mat?.filters).toEqual([]);
    expect(mat?.mapping).toEqual([expect.objectContaining({ source: 'x_recycled_pct', status: 'aprobado' })]);
    // Otro cliente no puede prepararla.
    expect((await p.call('orchestrator', `/internal/config/tenants/${A}/v1-template`, { actor: stranger })).status).toBe(404);
  });

  it('sin publicar y sin comprobar la paridad, no se puede cambiar de ruta', async () => {
    expect((await routing(connectionId)).status).toBe(409);
    await publish(await versionSpec(1));
    expect((await routing(connectionId)).status).toBe(409);
  });

  it('la comprobación da igual que la v1, y otro cliente no la puede pedir', async () => {
    const r = await parity();
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ ok: true, version: 1, differences: [] });
    expect(Number(r.body.records)).toBeGreaterThanOrEqual(5);
    expect((await parity('cus_test-only-ajeno')).status).toBe(404);
  });

  it('una versión que entrega distinto no pasa, y su diferencia dice qué campo, sin valores', async () => {
    const spec = await versionSpec(1);
    const mat = spec.targets.find((t) => t.target_id === 'norte')?.objects.find((o) => o.entity === 'material');
    if (!mat) throw new Error('Falta el objeto');
    mat.fields = mat.fields.filter((f) => f !== 'categoria');
    expect(await publish(spec)).toBe(2);
    const r = await parity();
    expect(r.body.ok).toBe(false);
    const diffs = r.body.differences as { product: string; kind: string; fields: string[] }[];
    expect(diffs.length).toBeGreaterThan(0);
    expect(diffs.every((d) => d.product === 'norte' && d.kind === 'campos' && d.fields.join() === 'categoria')).toBe(true);
    expect(JSON.stringify(r.body)).not.toContain('General');
    expect((await routing(connectionId)).status).toBe(409);
  });

  it('con paridad, el cliente final pasa a la conexión y lo nuevo se entrega según ella', async () => {
    await publish(await versionSpec(1));
    expect((await parity()).body.ok).toBe(true);
    expect((await routing(connectionId, stranger)).status).toBe(404);
    expect((await routing(connectionId)).status).toBe(200);
    expect((await p.db.tenant(A).get()).data()?.routing).toMatchObject({ connection_id: connectionId, by: admin.email });

    await p.odoo.save(DB, 'product.product', material(10, { name: 'Por la conexión', x_recycled_pct: 25 }));
    const rec = await waitFor('entrega por la conexión', async () => p.norte.record(A, 'material', 'MAT-00010'));
    expect(rec.data).toMatchObject({ codigo: 'MAT-00010', nombre: 'Por la conexión', envase: { pct_reciclado: 25 } });
    const rows = (await p.lineage.query({ tenantId: A, limit: 50_000 })).filter((r) => r.object_key === 'MAT-00010');
    expect(rows.find((r) => r.action === 'enrutado' && r.result === 'ok')?.target_field).toContain(connectionId);
    // Estado por destino: la entrega cuenta para este cliente final y Norte, y no aparece para otro cliente.
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const norte = (await p.lineage.destinations(since, MFW_CUSTOMER_ID)).find((d) => d.tenant_id === A && d.target === 'norte');
    expect(norte?.delivered).toBeGreaterThan(0);
    expect(norte?.last_delivered).toEqual(expect.any(String));
    expect(await p.lineage.destinations(since, 'cus_test-only-ajeno')).toEqual([]);
  });

  it('lo que cambia en la conexión publicada se aplica; al volver a la v1, todo vuelve a salir', async () => {
    const spec = await versionSpec((await conn()).published_version);
    const mat = spec.targets.find((t) => t.target_id === 'norte')?.objects.find((o) => o.entity === 'material');
    if (!mat) throw new Error('Falta el objeto');
    mat.filters = [{ field: 'nombre', op: 'ne', value: 'No enviar' }];
    await publish(spec);
    await p.odoo.save(DB, 'product.product', material(11, { name: 'No enviar' }));
    await waitFor('filtrado', async () =>
      (await p.lineage.query({ tenantId: A, limit: 50_000 })).find((r) => r.object_key === 'MAT-00011' && r.result === 'filtrado'));
    expect(p.norte.record(A, 'material', 'MAT-00011')).toBeFalsy();

    expect((await routing(null)).status).toBe(200);
    expect((await p.db.tenant(A).get()).data()?.routing).toBeNull();
    await p.odoo.save(DB, 'product.product', material(12, { name: 'No enviar' }));
    await waitFor('de nuevo por la v1', async () => p.norte.record(A, 'material', 'MAT-00012'));
  });
});
