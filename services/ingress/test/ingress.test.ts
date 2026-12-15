import { randomUUID } from 'node:crypto';
import { createLogger, HEADER_SIGNATURE, signedHeaders, type Logger } from '@brujula/shared';
import { MemoryBus, MemoryLineageStore, MemoryNonceStore, MemorySecretStore } from '@brujula/shared/testing';
import type { FastifyInstance } from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildIngress } from '../src/app.js';

const MFW = 'test-only-secret-mfw';
const TENANT_A = 'test-only-secret-a';
const notice = { model: 'product.product', id: 4812, write_date: '2026-12-13 10:24:08', action: 'write' };
const partner = { ...notice, model: 'res.partner' };

let app: FastifyInstance;
let bus: MemoryBus;
let lineage: MemoryLineageStore;
let logs: string[];
const quarantine = vi.fn(async () => undefined);

beforeEach(async () => {
  bus = new MemoryBus();
  lineage = new MemoryLineageStore();
  logs = [];
  quarantine.mockClear();
  const secrets = new MemorySecretStore();
  await secrets.set('odoo-mfw-webhook-hmac', MFW);
  await secrets.set('erp-tn_a-webhook-hmac', TENANT_A);
  await secrets.set('product-norte-webhook-hmac', 'test-only-secret-norte');
  const logger: Logger = createLogger('ingress', { write: (l: string) => void logs.push(l) });
  app = await buildIngress({
    logger,
    bus,
    secrets,
    nonces: new MemoryNonceStore(),
    lineage,
    quarantineForeignTenant: quarantine,
    rateLimitPerMinute: 50,
  });
});

const post = (url: string, body: string, headers: Record<string, string>) =>
  app.inject({ method: 'POST', url, payload: body, headers: { 'content-type': 'application/json', ...headers } });

describe('firma de webhooks (H1)', () => {
  const body = JSON.stringify(partner);

  it('firma válida: 202 y evento en control.cliente', async () => {
    const res = await post('/hooks/odoo-mfw', body, signedHeaders(MFW, body));
    expect(res.statusCode).toBe(202);
    expect(bus.published).toHaveLength(1);
    expect(bus.published[0]).toMatchObject({
      topic: 'control.cliente',
      event: { event_type: 'control.cliente.changed', object: 'cliente', object_key: '4812', origin: 'odoo_mfw' },
    });
    expect(lineage.rows.at(-1)).toMatchObject({ action: 'recepcion', result: 'aceptado', http_status: 202 });
  });

  it('cuerpo alterado: 401 y nada en el bus', async () => {
    const res = await post('/hooks/odoo-mfw', body.replace('4812', '4813'), signedHeaders(MFW, body));
    expect(res.statusCode).toBe(401);
    expect(bus.published).toHaveLength(0);
  });

  it.each([-301, 301])('timestamp fuera de ventana (%i s): 422', async (offset) => {
    const res = await post('/hooks/odoo-mfw', body, signedHeaders(MFW, body, { now: Date.now() + offset * 1000 }));
    expect(res.statusCode).toBe(422);
    expect(bus.published).toHaveLength(0);
  });

  it('nonce repetido: 409 y un solo evento', async () => {
    const headers = signedHeaders(MFW, body, { nonce: randomUUID() });
    expect((await post('/hooks/odoo-mfw', body, headers)).statusCode).toBe(202);
    expect((await post('/hooks/odoo-mfw', body, headers)).statusCode).toBe(409);
    expect(bus.published).toHaveLength(1);
  });

  it('una firma inválida no consume el nonce', async () => {
    const headers = signedHeaders(MFW, body);
    await post('/hooks/odoo-mfw', body, { ...headers, [HEADER_SIGNATURE]: '0'.repeat(64) });
    expect((await post('/hooks/odoo-mfw', body, headers)).statusCode).toBe(202);
  });

  it('sin cabeceras: 401', async () => {
    expect((await post('/hooks/odoo-mfw', body, {})).statusCode).toBe(401);
  });
});

describe('rutas y validación', () => {
  const body = JSON.stringify(notice);

  it('aviso del ERP: data.erp.changed con el tenant de la ruta', async () => {
    const res = await post('/hooks/erp/tn_a', body, signedHeaders(TENANT_A, body));
    expect(res.statusCode).toBe(202);
    expect(bus.published[0]).toMatchObject({
      topic: 'data.erp.changed',
      event: { tenant_id: 'tn_a', object: 'material', object_key: '4812', origin: 'erp' },
    });
  });

  it('resultado de Norte: data.resultado', async () => {
    const b = JSON.stringify({
      tenant_id: 'tn_a', object: 'huella', key: 'MAT-1', version: 1, occurred_at: '2026-12-13T10:24:08Z', data: { kg_co2e: 1 },
    });
    const res = await post('/hooks/product/norte', b, signedHeaders('test-only-secret-norte', b));
    expect(res.statusCode).toBe(202);
    expect(bus.published[0]).toMatchObject({ topic: 'data.resultado', event: { origin: 'product:norte', object_key: 'MAT-1' } });
  });

  it('el secreto de un tenant no sirve para otro, exista o no', async () => {
    expect((await post('/hooks/erp/tn_b', body, signedHeaders(TENANT_A, body))).statusCode).toBe(401);
    expect((await post('/hooks/odoo-mfw', body, signedHeaders(TENANT_A, body))).statusCode).toBe(401);
    expect(bus.published).toHaveLength(0);
  });

  it('un aviso firmado que declara otro tenant: 401, cuarentena y evento de seguridad', async () => {
    const b = JSON.stringify({ ...notice, tenant_id: 'tn_b' });
    const res = await post('/hooks/erp/tn_a', b, signedHeaders(TENANT_A, b));
    expect(res.statusCode).toBe(401);
    expect(bus.published).toHaveLength(0);
    expect(quarantine).toHaveBeenCalledOnce();
    expect(lineage.rows.at(-1)).toMatchObject({ action: 'webhook_rechazado', result: 'tenant_mismatch', tenant_id: 'tn_a' });
  });

  it.each(['no es json', '{}', JSON.stringify({ ...notice, model: 'res.users' }), JSON.stringify({ ...notice, extra: 1 })])(
    'cuerpo inválido: 400 (%s)',
    async (b) => {
      expect((await post('/hooks/erp/tn_a', b, signedHeaders(TENANT_A, b))).statusCode).toBe(400);
    },
  );

  it('más de 64 KB: 400', async () => {
    const b = JSON.stringify({ ...notice, extra: 'x'.repeat(65 * 1024) });
    expect((await post('/hooks/erp/tn_a', b, signedHeaders(TENANT_A, b))).statusCode).toBe(400);
  });

  it('rate limit: 429', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 52; i++) codes.push((await post('/hooks/odoo-mfw', body, {})).statusCode);
    expect(codes.at(-1)).toBe(429);
    expect((await app.inject('/healthz')).statusCode).toBe(200);
  });

  it('si el bus falla: 503 y el mismo envío se puede repetir', async () => {
    const headers = signedHeaders(TENANT_A, body);
    vi.spyOn(bus, 'publish').mockRejectedValueOnce(new Error('bus caído'));
    expect((await post('/hooks/erp/tn_a', body, headers)).statusCode).toBe(503);
    expect((await post('/hooks/erp/tn_a', body, headers)).statusCode).toBe(202);
  });

  it('los logs no llevan secretos ni firmas', async () => {
    const headers = signedHeaders(TENANT_A, body);
    await post('/hooks/erp/tn_a', body, { ...headers, [HEADER_SIGNATURE]: 'f'.repeat(64) });
    const all = logs.join('');
    expect(all).not.toContain('test-only');
    expect(all).not.toContain('f'.repeat(64));
  });
});
