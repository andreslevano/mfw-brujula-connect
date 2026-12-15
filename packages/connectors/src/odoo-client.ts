import { z } from 'zod';
import { WRITEBACK_PREFIX } from '@brujula/canonical-model';
import { BrujulaError, UpstreamError } from '@brujula/shared';
import { createOdooTransport, parseOdooUrl, type PostJson } from './safe-fetch.js';

export const odooRecordSchema = z.looseObject({ id: z.number().int().positive() });
export type OdooRecord = z.infer<typeof odooRecordSchema>;

export interface OdooClientOptions {
  url: string;
  apiKey: string;
  allowLocal?: boolean;
  post?: PostJson;
}

const MODEL = /^[a-z][a-z0-9_.]{1,80}$/;

/** Cliente de la API JSON-2 de Odoo 19 (sección 7.3). */
export class OdooClient {
  private readonly url: string;
  private readonly post: PostJson;
  constructor(private readonly opts: OdooClientOptions) {
    this.url = parseOdooUrl(opts.url, opts.allowLocal ?? false);
    this.post = opts.post ?? createOdooTransport(opts.allowLocal ?? false);
  }

  private async call(model: string, method: string, args: Record<string, unknown>): Promise<unknown> {
    if (!MODEL.test(model)) throw new BrujulaError('invalid_model', 'Modelo de Odoo no válido', { status: 400 });
    let res;
    try {
      res = await this.post(
        `${this.url}/json/2/${model}/${method}`,
        { authorization: `bearer ${this.opts.apiKey}`, 'content-type': 'application/json; charset=utf-8' },
        JSON.stringify(args),
      );
    } catch (e) {
      throw new UpstreamError('Odoo', null, 'no responde', e);
    }
    if (res.status < 200 || res.status >= 300) {
      // El cuerpo del error puede llevar datos del cliente: no se registra.
      throw new UpstreamError('Odoo', res.status, `${model}/${method} respondió ${res.status}`);
    }
    try {
      return JSON.parse(res.text) as unknown;
    } catch {
      throw new UpstreamError('Odoo', null, `${model}/${method} devolvió una respuesta que no es JSON`);
    }
  }

  async searchRead(
    model: string,
    args: { domain: unknown[]; fields?: string[]; limit: number; order?: string },
  ): Promise<OdooRecord[]> {
    return z.array(odooRecordSchema).parse(await this.call(model, 'search_read', { ...args, order: args.order ?? 'id asc' }));
  }

  async read(model: string, ids: number[], fields: string[]): Promise<OdooRecord[]> {
    if (!ids.length) return [];
    return z.array(odooRecordSchema).parse(await this.call(model, 'read', { ids, fields }));
  }

  /** Solo escribe en `x_brujula_*` (regla 7): cualquier otro campo es un error de programación. */
  async write(model: string, id: number, vals: Record<string, unknown>): Promise<void> {
    const forbidden = Object.keys(vals).filter((k) => !k.startsWith(WRITEBACK_PREFIX));
    if (forbidden.length) {
      throw new BrujulaError('forbidden_write', `Escritura no permitida en el ERP: ${forbidden.join(', ')}`);
    }
    await this.call(model, 'write', { ids: [id], vals });
  }

  /**
   * Genera una API key nueva con la actual (`res.users.apikeys/generate`).
   * TODO(brujula): confirmar en el Odoo del cliente piloto que `base.enable_programmatic_api_keys` está activo y
   * que el usuario de servicio puede generar claves; sin eso la rotación automática avisa y pide una clave nueva.
   */
  async generateApiKey(currentKey: string, expiration: Date): Promise<string> {
    const key = await this.call('res.users.apikeys', 'generate', {
      key: currentKey,
      scope: 'rpc',
      name: 'Brújula Connect',
      expiration_date: expiration.toISOString().slice(0, 19).replace('T', ' '),
    });
    return z.string().min(8).parse(key);
  }

  async revokeApiKey(key: string): Promise<void> {
    await this.call('res.users.apikeys', 'revoke', { key });
  }
}
