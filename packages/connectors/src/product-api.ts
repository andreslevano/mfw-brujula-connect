import { UpstreamError, type Product, type Scope, type TokenProvider } from '@brujula/shared';

/** Llamada HTTP a un producto con token de scope mínimo. Con un 401 renueva el token una sola vez. */
export class ProductApi {
  constructor(
    readonly product: Product,
    /** Sin URL, el producto no está configurado: cada llamada falla como producto caído y se reintenta. */
    private readonly baseUrl: string | undefined,
    private readonly tokens: TokenProvider,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async request(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    scope: Scope,
    opts: { body?: unknown; headers?: Record<string, string>; accept?: number[] } = {},
  ): Promise<{ status: number; body: unknown }> {
    if (!this.baseUrl) throw new UpstreamError(this.product, null, 'sin URL configurada');
    for (let attempt = 0; ; attempt++) {
      const token = await this.tokens.token(this.product, scope);
      let res: Response;
      try {
        res = await this.fetchFn(`${this.baseUrl}${path}`, {
          method,
          headers: {
            authorization: `Bearer ${token}`,
            ...(opts.body === undefined ? {} : { 'content-type': 'application/json' }),
            ...opts.headers,
          },
          body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
          redirect: 'error',
          signal: AbortSignal.timeout(20_000),
        });
      } catch (e) {
        throw new UpstreamError(this.product, null, 'no responde', e);
      }
      if (res.status === 401 && attempt === 0) {
        this.tokens.invalidate(this.product);
        continue;
      }
      if (!res.ok && !opts.accept?.includes(res.status)) {
        throw new UpstreamError(this.product, res.status, `respondió ${res.status}`);
      }
      return { status: res.status, body: await res.json().catch(() => null) };
    }
  }
}
