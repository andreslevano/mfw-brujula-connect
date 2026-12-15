import { describe, expect, it, vi } from 'vitest';
import { isBlockedAddress, OdooClient, parseOdooUrl, type HttpResult } from '../src/index.js';

describe('URL del Odoo del cliente (SSRF)', () => {
  it('normaliza una URL pública', () => {
    expect(parseOdooUrl('https://cliente.odoo.example/', false)).toBe('https://cliente.odoo.example');
  });
  it.each([
    'http://cliente.odoo.example', 'https://127.0.0.1', 'https://localhost', 'https://10.0.0.5', 'https://169.254.169.254',
    'https://[::1]', 'https://[::ffff:10.0.0.1]', 'https://2130706433', 'https://u:p@cliente.example', 'https://c.example/?x=1', 'file:///etc/passwd', 'no-url',
  ])('rechaza %s', (u) => expect(() => parseOdooUrl(u, false)).toThrow());
  it('local solo admite el Odoo falso', () => {
    expect(parseOdooUrl('http://127.0.0.1:4201/andes', true)).toBe('http://127.0.0.1:4201/andes');
    expect(() => parseOdooUrl('http://192.168.1.10', true)).toThrow();
  });
  it('clasifica las IP resueltas', () => {
    for (const ip of ['10.1.2.3', '172.20.0.1', '100.64.0.1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', 'basura']) expect(isBlockedAddress(ip)).toBe(true);
    for (const ip of ['8.8.8.8', '2a00:1450:4003:80e::200e']) expect(isBlockedAddress(ip)).toBe(false);
  });
});

describe('cliente JSON-2', () => {
  const client = (reply: HttpResult, seen: unknown[] = []): OdooClient =>
    new OdooClient({ url: 'https://c.example', apiKey: 'test-only-key', post: async (url, headers, body) => (seen.push({ url, headers, body: JSON.parse(body) }), reply) });

  it('usa la ruta, la cabecera y los argumentos de la sección 7.3', async () => {
    const seen: unknown[] = [];
    await client({ status: 200, text: '[{"id":1}]' }, seen).searchRead('product.product', { domain: [['id', '>', 0]], limit: 200 });
    expect(seen).toMatchObject([
      { url: 'https://c.example/json/2/product.product/search_read', headers: { authorization: 'bearer test-only-key' }, body: { limit: 200, order: 'id asc' } },
    ]);
  });
  it('solo escribe en x_brujula_*', async () => {
    const c = client({ status: 200, text: 'true' });
    await c.write('product.product', 1, { x_brujula_kg_co2e: 1 });
    await expect(c.write('product.product', 1, { x_brujula_kg_co2e: 1, name: 'x' })).rejects.toThrow(/no permitida/);
  });
  it('valida la respuesta y clasifica los errores', async () => {
    await expect(client({ status: 200, text: '[{"nombre":"sin id"}]' }).read('a.b', [1], [])).rejects.toThrow();
    await expect(client({ status: 503, text: 'x' }).read('a.b', [1], [])).rejects.toMatchObject({ retryable: true });
    await expect(client({ status: 401, text: 'x' }).read('a.b', [1], [])).rejects.toMatchObject({ retryable: false, httpStatus: 401 });
  });
});

describe('producto sin URL configurada', () => {
  it('falla como producto caído sin pedir token ni llamar a nada', async () => {
    const { ProductApi } = await import('../src/product-api.js');
    const tokens = { token: vi.fn(), invalidate: vi.fn() };
    const fetchFn = vi.fn();
    const api = new ProductApi('avocat', undefined, tokens, fetchFn as unknown as typeof fetch);
    await expect(api.request('POST', '/brujula/v1/tenants', 'provision:write')).rejects.toMatchObject({ name: 'UpstreamError' });
    expect(tokens.token).not.toHaveBeenCalled();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
