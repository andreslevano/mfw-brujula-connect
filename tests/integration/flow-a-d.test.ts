import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { local, TEST_PORTS } from '../../dev/config.js';
import { startPlatform, stateOf, statusOf, waitFor, type Platform } from './harness.js';

let p: Platform;
beforeAll(async () => {
  p = await startPlatform();
});
afterAll(() => p?.stop());

describe('Flujo A: alta de cliente', () => {
  it('da de alta en Avocat y Norte y abre una tarea para Manglai', async () => {
    await p.saveClient({ id: 10, name: 'Agrícola Los Andes S.A.', solutions: ['avocat', 'norte', 'manglai'] });
    const id = 'tn_agricola-los-andes';
    await waitFor('productos activos', async () => (await stateOf(p, id, 'avocat')) === 'activo' && (await stateOf(p, id, 'norte')) === 'activo');

    expect(p.avocat.tenants.get(id)?.info).toEqual({ tenant_id: id, name: 'Agrícola Los Andes S.A.', tax_id: 'B99000127', country: 'ES' });
    // Contrato de datos 9.1: Norte no recibe el identificador fiscal.
    expect(p.norte.tenants.get(id)?.info).toEqual({ tenant_id: id, name: 'Agrícola Los Andes S.A.', country: 'ES' });
    expect([...(p.avocat.tenants.get(id)?.users.keys() ?? [])]).toEqual(['admin@cliente-10.example']);

    expect(await stateOf(p, id, 'manglai')).toBe('pendiente_manual');
    const tasks = await p.db.tasks.where('tenant_id', '==', id).get();
    expect(tasks.docs.map((t) => t.data())).toMatchObject([{ product: 'manglai', kind: 'alta', status: 'abierta' }]);
    // Faltan los maestros del ERP.
    await waitFor('estado carga_inicial', async () => (await statusOf(p, id)) === 'carga_inicial');

    const done = await p.call('orchestrator', `/internal/tasks/${tasks.docs[0]?.id}/complete`, { actor: 'operador@mfw.example' });
    expect(done.status).toBe(200);
    expect(await stateOf(p, id, 'manglai')).toBe('activo');
  });

  it('un segundo aviso sin cambios no repite el alta', async () => {
    const id = 'tn_agricola-los-andes';
    const before = (await p.db.provisioning(id).doc('norte').get()).data();
    await p.saveClient({ id: 10, name: 'Agrícola Los Andes S.A.', solutions: ['avocat', 'norte', 'manglai'] });
    await waitFor('segundo evento procesado', async () => (await p.lineage.query({ actions: ['recepcion'] })).length >= 2);
    await new Promise((r) => setTimeout(r, 500));
    expect((await p.db.provisioning(id).doc('norte').get()).data()).toEqual(before);
    expect((await p.db.tasks.where('tenant_id', '==', id).get()).size).toBe(1);
    expect((await p.db.tenants.get()).size).toBe(1);
  });

  it('un producto caído deja al cliente en provision_parcial y se recupera al volver', async () => {
    const id = 'tn_fruticola-valle-verde';
    p.norte.down = true;
    await p.saveClient({ id: 11, name: 'Frutícola Valle Verde Ltda.', solutions: ['avocat', 'norte'] });
    await waitFor('error en Norte', async () => (await stateOf(p, id, 'norte')) === 'error');
    await waitFor('Avocat sigue', async () => (await stateOf(p, id, 'avocat')) === 'activo');
    await waitFor('provision_parcial', async () => (await statusOf(p, id)) === 'provision_parcial');

    const failed = (await p.db.provisioning(id).doc('norte').get()).data();
    expect(failed).toMatchObject({ attempts: 1, last_error: expect.stringContaining('503') });
    expect(Date.parse(failed?.next_retry_at ?? '')).toBeGreaterThan(Date.now());

    // El job no adelanta un reintento que aún no toca.
    await p.call('orchestrator', '/jobs/retry-provisioning');
    expect(await stateOf(p, id, 'norte')).toBe('error');

    p.norte.down = false;
    await p.db.provisioning(id).doc('norte').update({ next_retry_at: new Date().toISOString() });
    await p.call('orchestrator', '/jobs/retry-provisioning');
    expect(await stateOf(p, id, 'norte')).toBe('activo');
    expect(await statusOf(p, id)).toBe('carga_inicial');
  });

  it('tras 24 h de fallos pasa a fallido y solo lo reabre una persona', async () => {
    const id = 'tn_lacteos-del-sur';
    p.avocat.down = true;
    await p.saveClient({ id: 12, name: 'Lácteos del Sur S.A.S.', solutions: ['avocat'] });
    await waitFor('error en Avocat', async () => (await stateOf(p, id, 'avocat')) === 'error');
    await p.db.provisioning(id).doc('avocat').update({
      first_error_at: new Date(Date.now() - 25 * 3_600_000).toISOString(), next_retry_at: new Date().toISOString(),
    });
    await p.call('orchestrator', '/jobs/retry-provisioning');
    expect(await stateOf(p, id, 'avocat')).toBe('fallido');
    p.avocat.down = false;
    await p.call('orchestrator', '/jobs/retry-provisioning');
    expect(await stateOf(p, id, 'avocat')).toBe('fallido');
    const res = await p.call('orchestrator', `/internal/tenants/${id}/retry/avocat`, { actor: 'operador@mfw.example' });
    expect(res.body).toEqual({ state: 'activo' });
  });

  it('un identificador fiscal inválido va a cuarentena (Q02) y no da de alta nada', async () => {
    await p.saveClient({ id: 13, name: 'Cliente Erróneo S.L.', vat: 'B99000000', solutions: ['avocat'] });
    const q = await waitFor('cuarentena de cliente', async () =>
      (await p.db.quarantine.where('object', '==', 'cliente').get()).docs[0]?.data(),
    );
    expect(q).toMatchObject({ rule_id: 'Q02', status: 'abierta', tenant_id: 'tn_cliente-erroneo' });
    expect(p.avocat.tenants.has('tn_cliente-erroneo')).toBe(false);

    await p.saveClient({ id: 13, name: 'Cliente Erróneo S.L.', solutions: ['avocat'] });
    await waitFor('alta tras corregir', async () => (await stateOf(p, 'tn_cliente-erroneo', 'avocat')) === 'activo');
    expect((await p.db.quarantine.where('object', '==', 'cliente').get()).docs[0]?.data().status).toBe('resuelta');
  });
});

describe('cambio de contrato y flujo D: baja', () => {
  const id = 'tn_envases-ibericos';

  it('quitar una solución revoca solo esa', async () => {
    await p.saveClient({ id: 20, name: 'Envases Ibéricos S.L.', solutions: ['avocat', 'norte', 'sur'] });
    await waitFor('activos', async () => (await stateOf(p, id, 'norte')) === 'activo' && (await stateOf(p, id, 'avocat')) === 'activo');
    await p.saveClient({ id: 20, name: 'Envases Ibéricos S.L.', solutions: ['norte', 'sur'] });
    await waitFor('Avocat revocado', async () => (await stateOf(p, id, 'avocat')) === 'revocado');
    expect(p.avocat.tenants.get(id)?.revoked).toBe(true);
    expect(p.norte.tenants.get(id)?.revoked).toBe(false);
  });

  it('la baja corta productos, sesiones y credencial del ERP, aunque un producto falle al principio', async () => {
    p.odoo.createDb('envases', 'test-only-erp-key-envases');
    await p.connectErp(id, 'envases');
    const idp = (await p.db.tenant(id).get()).data()?.idp_tenant_id;
    expect(idp).toBeTruthy();

    p.norte.down = true;
    await p.saveClient({ id: 20, name: 'Envases Ibéricos S.L.', solutions: ['norte'], isClient: false });
    await waitFor('sesiones revocadas', async () => (await p.db.tenant(id).get()).data()?.sessions_revoked_at);
    await waitFor('ERP desactivado', async () => (await p.db.tenant(id).get()).data()?.erp_disabled_at);
    expect(await statusOf(p, id)).toBe('baja_en_curso');
    expect(await stateOf(p, id, 'norte')).toBe('revocando');

    p.norte.down = false;
    await p.db.provisioning(id).doc('norte').update({ next_retry_at: new Date().toISOString() });
    await p.call('orchestrator', '/jobs/retry-provisioning');
    expect(await stateOf(p, id, 'norte')).toBe('revocado');
    expect(p.norte.tenants.get(id)?.revoked).toBe(true);
    // Sur va por tarea manual y nunca llegó a activarse: se cancela.
    expect(await stateOf(p, id, 'sur')).toBe('revocado');
    expect(await statusOf(p, id)).toBe('baja_completada');

    expect(await p.secrets.get(`erp-${id}-api-key`)).toBeNull();
    expect((await p.db.erpConnection(id).get()).data()?.status).toBe('revocado');
    const users = await fetch(
      `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-brujula/tenants/${idp}/accounts:query`,
      { method: 'POST', headers: { authorization: 'Bearer owner', 'content-type': 'application/json' }, body: '{}' },
    ).then((r) => r.json() as Promise<{ userInfo: { disabled?: boolean }[] }>);
    expect(users.userInfo).toHaveLength(1);
    expect(users.userInfo[0]?.disabled).toBe(true);
  });

  it('a los 30 días se borran los datos del cliente y se conserva el lineage', async () => {
    await p.call('orchestrator', '/jobs/cleanup');
    expect(await statusOf(p, id)).toBe('baja_completada');
    await p.db.tenant(id).update({ baja_completed_at: new Date(Date.now() - 31 * 86_400_000).toISOString() });
    const res = await p.call('orchestrator', '/jobs/cleanup');
    expect(res.body).toEqual({ purged: [id] });
    expect((await p.db.tenant(id).get()).exists).toBe(false);
    expect((await p.db.provisioning(id).get()).size).toBe(0);
    expect((await p.lineage.query({ tenantId: id })).length).toBeGreaterThan(0);
  });

  it('un cliente sin alta previa que no es cliente se ignora', async () => {
    const before = (await p.db.tenants.get()).size;
    await p.saveClient({ id: 30, name: 'Un proveedor cualquiera', solutions: [], isClient: false });
    await new Promise((r) => setTimeout(r, 700));
    expect((await p.db.tenants.get()).size).toBe(before);
    expect((await fetch(`${local(TEST_PORTS.ingress)}/healthz`)).status).toBe(200);
  });
});
