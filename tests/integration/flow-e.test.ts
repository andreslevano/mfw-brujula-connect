import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { material, supplier } from './data.js';
import { sleep, startPlatform, stateOf, statusOf, waitFor, type Platform } from './harness.js';

const TOTAL = 5_000;
const id = 'tn_cafe-altura';
let p: Platform;

const runs = async () => (await p.db.initialLoads(id).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const lastRun = async () => (await runs()).sort((a, b) => (a.started_at < b.started_at ? 1 : -1))[0];

beforeAll(async () => {
  p = await startPlatform();
  await p.saveClient({ id: 10, name: 'Café Altura S.A.C.', vat: '20600012348', country: 'PE', solutions: ['avocat', 'norte'] });
  await waitFor('alta', async () => (await stateOf(p, id, 'avocat')) === 'activo' && (await stateOf(p, id, 'norte')) === 'activo');
  p.odoo.createDb('cafe', 'test-only-erp-key-cafe');
  p.odoo.load('cafe', 'product.product', Array.from({ length: TOTAL }, (_, i) =>
    // 10 unidades fuera de catálogo y 5 pesos negativos
    material(i + 1, i < 10 ? { uom_id: [9, 'Unidad(es)'] } : i < 15 ? { weight: -2.5 } : {}),
  ));
  p.odoo.load('cafe', 'res.partner', [supplier(1), supplier(2), { id: 3, name: 'No es proveedor', supplier_rank: 0 }]);
});
afterAll(() => p?.stop());

describe('Flujo E: conexión del ERP y carga inicial', () => {
  it('rechaza una clave que Odoo no acepta y no guarda nada', async () => {
    const res = await p.call('erp-connector', `/internal/tenants/${id}/erp-connection`, {
      odoo_url: 'http://127.0.0.1:5201/cafe', service_user: 'x', api_key: 'test-only-clave-mala', actor: 'test',
    });
    expect(res.status).toBe(400);
    expect(await p.secrets.get(`erp-${id}-api-key`)).toBeNull();
    expect((await p.db.erpConnection(id).get()).exists).toBe(false);
  });

  it('carga 5.000 materiales; al cortar y relanzar retoma desde el cursor', async () => {
    // El Odoo del cliente se cae al pedir la página 12 de materiales.
    p.odoo.onCall = (call, n) => {
      if (call === 'product.product/search_read' && n === 14) p.odoo.down = true;
    };
    await p.connectErp(id, 'cafe');
    const cut = await waitFor('carga cortada', async () => {
      const r = await lastRun();
      return p.odoo.down && r?.lease_owner === null ? r : null;
    });
    expect(cut.status).toBe('en_curso');
    const cursor = cut.cursor_by_object.material?.last_id ?? 0;
    expect(cursor).toBeGreaterThan(0);
    expect(cursor).toBeLessThan(TOTAL);
    expect(await statusOf(p, id)).toBe('carga_inicial');

    const pagesBefore = p.odoo.calls.get('product.product/search_read') ?? 0;
    p.odoo.onCall = null;
    p.odoo.down = false;
    expect((await p.call('erp-connector', '/jobs/resume-loads')).body).toEqual({ resumed: 1 });
    const done = await waitFor('carga completada', async () => ((await lastRun())?.status === 'completada' ? lastRun() : null), 100_000);

    // Solo lee lo que faltaba, más el registro de muestra.
    const pagesAfter = (p.odoo.calls.get('product.product/search_read') ?? 0) - pagesBefore;
    expect(pagesAfter).toBeLessThanOrEqual((TOTAL - cursor) / 200 + 2);
    expect(await runs()).toHaveLength(1);

    expect(done?.counts).toMatchObject({ read: TOTAL + 2, quarantined: 15, valid: TOTAL + 2 - 15, parked: 0 });
    expect(done?.report?.main_causes).toEqual([
      { cause: 'Unidad de medida no mapeada', count: 10 },
      { cause: 'Valor fuera de rango', count: 5 },
    ]);
    // La carga se da por completada al repartir; la entrega va por `data.delivery` y termina poco después.
    await waitFor('entregas en Norte', async () => p.norte.count(id, 'material') === TOTAL - 15, 100_000);
    await waitFor('entregas en Avocat', async () => p.avocat.count(id, 'proveedor') === 2);
    expect(p.avocat.count(id, 'material')).toBe(0);
    // Lotes de 50, sin repetir ninguno tras el corte.
    await sleep(1_500);
    expect(p.norte.batches.filter((b) => b.object === 'material')).toHaveLength(TOTAL / 50);
    // El estado del cliente se recalcula justo después de cerrar la carga.
    await waitFor('cliente activo', async () => (await statusOf(p, id)) === 'activo');
  });

  it('si el estado del cliente no se llegó a recalcular, lo hace el job periódico', async () => {
    await p.db.tenant(id).update({ status: 'carga_inicial' });
    await p.call('orchestrator', '/jobs/retry-provisioning');
    expect(await statusOf(p, id)).toBe('activo');
  });

  it('relanzar la carga no reenvía lo que no ha cambiado', async () => {
    const before = p.norte.batches.length;
    await p.call('erp-connector', `/internal/tenants/${id}/initial-load`, { actor: 'test' });
    const second = await waitFor('segunda carga', async () => {
      const r = await lastRun();
      return (await runs()).length === 2 && r?.status === 'completada' ? r : null;
    }, 100_000);
    // Nada sale hacia la cola: se espera un poco por si algo llegara tarde.
    await sleep(1_500);
    expect(p.norte.batches.length).toBe(before);
    expect(second.counts.read).toBe(TOTAL + 2);
    expect(second.counts.quarantined).toBe(15);
  });
});

describe('ciclo de vida de la credencial', () => {
  it('a los 80 días rota sola y revoca la clave anterior', async () => {
    const old = await p.secrets.get(`erp-${id}-api-key`);
    expect((await p.call('erp-connector', '/jobs/rotate-keys')).body).toEqual({ rotated: [], failed: [] });
    await p.db.erpConnection(id).update({ key_created_at: new Date(Date.now() - 81 * 86_400_000).toISOString() });
    expect((await p.call('erp-connector', '/jobs/rotate-keys')).body).toEqual({ rotated: [id], failed: [] });
    expect(await p.secrets.get(`erp-${id}-api-key`)).not.toBe(old);
    expect((await p.call('erp-connector', `/internal/tenants/${id}/erp-connection/test`, { actor: 'test' })).body).toMatchObject({ ok: true });
    const withOld = await fetch('http://127.0.0.1:5201/cafe/json/2/res.partner/read', {
      method: 'POST', headers: { authorization: `bearer ${old}`, 'content-type': 'application/json' }, body: '{"ids":[1]}',
    });
    expect(withOld.status).toBe(401);
  });

  it('si Odoo no deja generar claves, lo avisa y no pierde la actual', async () => {
    p.odoo.allowKeyGeneration = false;
    const res = await p.call('erp-connector', `/internal/tenants/${id}/erp-connection/rotate`, { actor: 'test' });
    expect(res.status).toBe(409);
    expect((await p.call('erp-connector', `/internal/tenants/${id}/erp-connection/test`, { actor: 'test' })).body).toMatchObject({ ok: true });
  });

  it('el cliente revoca: sin secretos, y los avisos posteriores se rechazan', async () => {
    await p.call('erp-connector', `/internal/tenants/${id}/erp-connection/disable`, { actor: 'cliente' });
    expect(await p.secrets.get(`erp-${id}-api-key`)).toBeNull();
    const status = await waitFor('aviso rechazado', async () => {
      const r = await p.odoo.save('cafe', 'product.product', { id: 1, name: 'Cambio' });
      return r.status === 401 ? r.status : null;
    });
    expect(status).toBe(401);
  });
});
