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
  it('un cambio en su Odoo llega a Norte, leído con la credencial del sistema', async () => {
    await p.odoo.save(DB, 'product.product', material(31, { name: 'Palta Hass' }));
    const rec = await waitFor('entrega en Norte', async () => p.norte.record(A, 'material', 'MAT-00031'));
    expect(rec.data).toMatchObject({ codigo: 'MAT-00031', nombre: 'Palta Hass' });
    const rows = (await p.lineage.query({ tenantId: A, limit: 50_000 })).filter((r) => r.object_key === 'MAT-00031');
    expect(rows.some((r) => r.component === 'erp-connector' && r.action === 'lectura_erp' && r.result === 'ok')).toBe(true);
    // No hizo falta la conexión ERP de la v1.
    expect((await p.db.erpConnection(A).get()).exists).toBe(false);
  });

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

  it('nada de la credencial ni de la firma en los logs', async () => {
    const { readFile } = await import('node:fs/promises');
    const logs = await readFile(p.logFile, 'utf8');
    expect(logs).not.toContain(KEY);
    expect(logs).not.toContain(secret);
  });
});
