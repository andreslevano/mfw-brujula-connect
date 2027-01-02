import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { supplier } from './data.js';
import { sleep, startPlatform, stateOf, waitFor, type Platform } from './harness.js';

/** Entrega por destino (plan, PR 7): cola `data.delivery`, disyuntor y aparcado. */
const A = 'tn_agricola-los-andes';
let p: Platform;

beforeAll(async () => {
  p = await startPlatform();
  await p.saveClient({ id: 1, name: 'Agrícola Los Andes S.A.', vat: '76000123-6', country: 'CL', solutions: ['avocat', 'norte'] });
  await waitFor('alta', async () => (await stateOf(p, A, 'norte')) === 'activo' && (await stateOf(p, A, 'avocat')) === 'activo');
  p.odoo.createDb('andes', 'test-only-erp-key-andes');
  await p.connectErp(A, 'andes');
});
afterAll(() => p?.stop());

describe('un destino caído no frena a otro', () => {
  it('con Norte caído, Avocat recibe; tras 5 fallos el disyuntor se abre y lo de Norte espera aparcado', async () => {
    p.norte.down = true;
    for (let id = 1; id <= 6; id++) await p.odoo.save('andes', 'res.partner', supplier(100 + id));
    // Avocat no espera a Norte. Los proveedores van a los dos productos.
    for (let id = 1; id <= 6; id++) await waitFor(`Avocat ${id}`, async () => p.avocat.record(A, 'proveedor', `PRV-${100 + id}`));

    const breaker = await waitFor('disyuntor abierto', async () => {
      const b = (await p.db.breaker('norte').get()).data();
      return b?.open_until && Date.parse(b.open_until) > Date.now() ? b : null;
    }, 60_000);
    expect(breaker.last_error).toBeTruthy();
    const parked = await waitFor('aparcados por el disyuntor', async () => {
      const docs = (await p.db.parked.where('tenant_id', '==', A).get()).docs.map((d) => d.data());
      return docs.length && docs.every((d) => d.waits_for.object === 'destino' && d.product === 'norte') ? docs : null;
    }, 60_000);
    expect(parked.length).toBeGreaterThan(0);
    expect(p.avocat.record(A, 'proveedor', 'PRV-101')).toBeTruthy();
  });

  it('cuando Norte vuelve y el disyuntor se cierra, el job de aparcados lo entrega todo', async () => {
    p.norte.down = false;
    await p.db.breaker('norte').set({ failures: 0, open_until: new Date(Date.now() - 1_000).toISOString(), last_error: null, updated_at: new Date().toISOString() });
    // El job va por lotes y algún mensaje puede aparcarse después de la primera pasada: se lanza hasta que llegan los seis.
    await waitFor('los seis en Norte', async () => {
      const due = await p.db.parked.get();
      await Promise.all(due.docs.map((d) => d.ref.update({ next_retry_at: new Date().toISOString() })));
      await sleep(200);
      await p.call('pipeline', '/jobs/retry-parked');
      await sleep(1_000);
      return [1, 2, 3, 4, 5, 6].every((id) => p.norte.record(A, 'proveedor', `PRV-${100 + id}`));
    }, 90_000);
    await waitFor('sin aparcados', async () => (await p.db.parked.get()).size === 0);
    expect((await p.db.breaker('norte').get()).data()).toMatchObject({ failures: 0, open_until: null });
  });
});
