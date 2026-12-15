import { z } from 'zod';
import { BrujulaError, UpstreamError } from './errors.js';
import { secretNames, type SecretStore } from './secrets.js';
import type { Product } from './domain.js';

export const SCOPES = ['provision:write', 'users:write', 'access:revoke', 'data:write', 'data:read'] as const;
export type Scope = (typeof SCOPES)[number];

/** Vida máxima aceptada de un token: 15 min (regla 1 de la sección 11). */
const MAX_TOKEN_SECONDS = 15 * 60;

const clientSchema = z.object({ client_id: z.string().min(1), client_secret: z.string().min(1) });
const tokenSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().refine((t) => t.toLowerCase() === 'bearer'),
  expires_in: z.number().positive(),
});

export interface TokenProvider {
  token(product: Product, scope: Scope): Promise<string>;
  invalidate(product: Product): void;
}

/** OAuth2 client credentials con un único scope por token. Los tokens solo viven en memoria. */
export class OAuthTokenProvider implements TokenProvider {
  private readonly cache = new Map<string, { token: string; until: number }>();
  constructor(
    private readonly secrets: SecretStore,
    private readonly baseUrls: Partial<Record<Product, string>>,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  invalidate(product: Product): void {
    for (const key of this.cache.keys()) if (key.startsWith(`${product}|`)) this.cache.delete(key);
  }

  async token(product: Product, scope: Scope): Promise<string> {
    const key = `${product}|${scope}`;
    const hit = this.cache.get(key);
    if (hit && hit.until > this.now()) return hit.token;
    const base = this.baseUrls[product];
    if (!base) throw new BrujulaError('product_not_configured', `${product} no tiene URL configurada`);
    const raw = await this.secrets.get(secretNames.oauthClient(product));
    if (!raw) throw new BrujulaError('missing_secret', `Falta el secreto ${secretNames.oauthClient(product)}`);
    const client = parseClient(raw, product);
    let res: Response;
    try {
      res = await this.fetchFn(`${base}/oauth/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'client_credentials', scope, ...client }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (e) {
      throw new UpstreamError(product, null, 'no responde al pedir el token', e);
    }
    if (!res.ok) throw new UpstreamError(product, res.status, `token rechazado (${res.status})`);
    const body = tokenSchema.parse(await res.json());
    const ttl = Math.min(body.expires_in, MAX_TOKEN_SECONDS);
    this.cache.set(key, { token: body.access_token, until: this.now() + Math.max(0, ttl - 30) * 1000 });
    return body.access_token;
  }
}

/** El error de JSON.parse incluye parte del texto: aquí se sustituye para no filtrar el secreto. */
function parseClient(raw: string, product: Product): z.infer<typeof clientSchema> {
  try {
    return clientSchema.parse(JSON.parse(raw));
  } catch {
    throw new BrujulaError('invalid_secret', `El secreto OAuth de ${product} no tiene el formato esperado`);
  }
}
