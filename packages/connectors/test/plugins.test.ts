import { describe, expect, it } from 'vitest';
import { CATALOG } from '@brujula/shared/catalog';
import { PLUGINS, pluginFor } from '../src/plugins.js';
import type { PostJson } from '../src/safe-fetch.js';

const reply = (status: number, body: unknown): PostJson => async () => ({ status, text: JSON.stringify(body) });
const KEY = 'test-only-clave-odoo';

describe('plugins de conector', () => {
  it('hay plugin para cada ficha del catálogo marcada con plugin, y solo para esas', () => {
    expect(Object.keys(PLUGINS).sort()).toEqual(CATALOG.filter((e) => e.plugin).map((e) => e.type).sort());
  });

  it('Odoo: la credencial es una clave de API; la prueba lee contactos y traduce el rechazo', async () => {
    const odoo = pluginFor('odoo-19');
    expect(odoo?.credential({ api_key: KEY })).toBe(KEY);
    expect(() => odoo?.credential({ api_key: 'corta' })).toThrow(/al menos 8/);
    await expect(odoo?.test({ config: { url: 'https://odoo.example' }, credential: KEY, allowLocal: false, post: reply(200, []) })).resolves.toBeUndefined();
    await expect(odoo?.test({ config: { url: 'https://odoo.example' }, credential: KEY, allowLocal: false, post: reply(401, {}) }))
      .rejects.toMatchObject({ code: 'prueba_fallida', message: expect.stringMatching(/rechaza la clave/) });
  });

  it('Avocat y Norte: client_id y client_secret; la prueba pide un token', async () => {
    const norte = pluginFor('norte');
    const cred = norte?.credential({ client_id: 'test-only-id', client_secret: 'test-only-secreto' }) ?? '';
    expect(JSON.parse(cred)).toEqual({ client_id: 'test-only-id', client_secret: 'test-only-secreto' });
    await expect(norte?.test({ config: { url: 'https://norte.example' }, credential: cred, allowLocal: false, post: reply(200, { access_token: 'x' }) })).resolves.toBeUndefined();
    await expect(norte?.test({ config: { url: 'https://norte.example' }, credential: cred, allowLocal: false, post: reply(401, {}) }))
      .rejects.toMatchObject({ message: 'Norte rechaza el client_id o el client_secret.' });
  });

  it('el mensaje de error nunca repite la respuesta del sistema ni la credencial', async () => {
    const leak: PostJson = async () => ({ status: 500, text: `error con ${KEY} y datos del cliente` });
    const err = await pluginFor('odoo-19')?.test({ config: { url: 'https://odoo.example' }, credential: KEY, allowLocal: false, post: leak }).catch((e: Error) => e);
    expect(String((err as Error).message)).not.toContain(KEY);
    expect(String((err as Error).message)).not.toContain('datos del cliente');
  });

  it('sin la excepción de local, no acepta direcciones internas (SSRF)', async () => {
    const norte = pluginFor('norte');
    const cred = JSON.stringify({ client_id: 'test-only-id', client_secret: 'test-only-secreto' });
    await expect(norte?.test({ config: { url: 'https://127.0.0.1' }, credential: cred, allowLocal: false, post: reply(200, { access_token: 'x' }) })).rejects.toBeTruthy();
  });
});
