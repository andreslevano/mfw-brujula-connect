import { BrujulaError } from '@brujula/shared';
import { z } from 'zod';
import { OdooClient } from './odoo-client.js';
import { createOdooTransport, parseOdooUrl, type PostJson } from './safe-fetch.js';

/**
 * Plugins de conector (diseño multicliente §6.1, plan PR 6). Un plugin por tipo LIVE del catálogo, con el mismo `type`.
 * Esta versión de la interfaz solo prueba la conexión; leer y entregar llegan con el runtime (PR 7).
 *
 * Reglas para todo plugin:
 * - la URL la escribe el cliente: siempre por el transporte con protección SSRF, salvo en local;
 * - los mensajes de error los escribe el plugin, nunca el cuerpo de la respuesta: puede llevar datos o secretos;
 * - la credencial llega ya leída de Secret Manager y no sale de aquí.
 */
export const PLUGIN_INTERFACE_VERSION = 1;

export interface TestInput {
  config: Record<string, unknown>;
  /** Valor del secreto tal cual está en Secret Manager. */
  credential: string;
  allowLocal: boolean;
  /** Para los tests: sustituye al transporte real. */
  post?: PostJson;
}

export interface ConnectorPlugin {
  type: string;
  version: typeof PLUGIN_INTERFACE_VERSION;
  /** Valida la forma de la credencial antes de guardarla. Devuelve el valor que se guarda. */
  credential(input: unknown): string;
  /** Lanza un `BrujulaError` con un mensaje para el usuario si no conecta. */
  test(input: TestInput): Promise<void>;
}

const fail = (message: string): BrujulaError => new BrujulaError('prueba_fallida', message, { status: 422 });
const badCredential = (message: string): BrujulaError => new BrujulaError('credencial_no_valida', message, { status: 400 });

const apiKey = z.object({ api_key: z.string().trim().min(8).max(512) });
const oauthClient = z.object({ client_id: z.string().trim().min(1).max(256), client_secret: z.string().trim().min(8).max(512) });

const odoo19: ConnectorPlugin = {
  type: 'odoo-19',
  version: PLUGIN_INTERFACE_VERSION,
  credential(input) {
    const parsed = apiKey.safeParse(input);
    if (!parsed.success) throw badCredential('La clave de API de Odoo tiene que tener al menos 8 caracteres.');
    return parsed.data.api_key;
  },
  async test({ config, credential, allowLocal, post }) {
    const url = z.string().parse(config.url);
    const odoo = new OdooClient({ url, apiKey: credential, allowLocal, ...(post ? { post } : {}) });
    try {
      // Lo mínimo que toda conexión de Odoo necesita: leer contactos.
      await odoo.searchRead('res.partner', { domain: [], fields: ['id'], limit: 1 });
    } catch (e) {
      const status = (e as { httpStatus?: number | null }).httpStatus ?? null;
      if (status === 401 || status === 403) throw fail('Odoo rechaza la clave, o al usuario le falta permiso de lectura sobre contactos.');
      throw fail('No se pudo conectar con ese Odoo. Revisa la URL y que sea accesible desde internet.');
    }
  },
};

/** Avocat y Norte: OAuth 2.0 con credenciales de cliente. Basta con conseguir un token. */
function oauthProduct(type: 'avocat' | 'norte', label: string): ConnectorPlugin {
  return {
    type,
    version: PLUGIN_INTERFACE_VERSION,
    credential(input) {
      const parsed = oauthClient.safeParse(input);
      if (!parsed.success) throw badCredential(`Escribe el client_id y el client_secret de ${label}.`);
      return JSON.stringify(parsed.data);
    },
    async test({ config, credential, allowLocal, post }) {
      const base = parseOdooUrl(z.string().parse(config.url), allowLocal);
      const client = oauthClient.parse(JSON.parse(credential));
      const send = post ?? createOdooTransport(allowLocal);
      let res;
      try {
        res = await send(`${base}/oauth/token`, { 'content-type': 'application/x-www-form-urlencoded' }, new URLSearchParams({
          grant_type: 'client_credentials', scope: 'data:read', ...client,
        }).toString());
      } catch {
        throw fail(`${label} no responde. Revisa la URL.`);
      }
      if (res.status === 400 || res.status === 401 || res.status === 403) throw fail(`${label} rechaza el client_id o el client_secret.`);
      if (res.status < 200 || res.status >= 300) throw fail(`${label} respondió con un error (${res.status}).`);
      const ok = z.object({ access_token: z.string().min(1) }).safeParse(safeJson(res.text));
      if (!ok.success) throw fail(`${label} no devolvió un token.`);
    },
  };
}

const safeJson = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
};

export const PLUGINS: Readonly<Record<string, ConnectorPlugin>> = {
  'odoo-19': odoo19,
  avocat: oauthProduct('avocat', 'Avocat'),
  norte: oauthProduct('norte', 'Norte'),
};

export const pluginFor = (type: string): ConnectorPlugin | undefined => PLUGINS[type];
