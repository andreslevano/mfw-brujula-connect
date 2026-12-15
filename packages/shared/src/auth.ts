import { GoogleAuth, OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import { BrujulaError, UpstreamError } from './errors.js';
import type { Runtime } from './runtime.js';

/** Comprueba quién llama a una ruta interna (push de Pub/Sub, Scheduler, Workflows u otro servicio). */
export interface CallerVerifier {
  verify(authorization: string | undefined): Promise<string>;
}

export class OidcVerifier implements CallerVerifier {
  constructor(
    private readonly audience: string,
    private readonly allowed: string[],
    private readonly client = new OAuth2Client(),
  ) {
    if (!audience || allowed.length === 0) {
      throw new BrujulaError('invalid_config', 'Faltan SERVICE_AUDIENCE o ALLOWED_CALLERS');
    }
  }
  async verify(authorization: string | undefined): Promise<string> {
    const token = /^Bearer (.+)$/i.exec(authorization ?? '')?.[1];
    if (!token) throw new BrujulaError('unauthenticated', 'Falta el token OIDC', { status: 401 });
    try {
      const ticket = await this.client.verifyIdToken({ idToken: token, audience: this.audience });
      const p = ticket.getPayload();
      if (p?.email && p.email_verified && this.allowed.includes(p.email)) return p.email;
    } catch (e) {
      throw new BrujulaError('unauthenticated', 'Token OIDC no válido', { status: 401, cause: e });
    }
    throw new BrujulaError('forbidden', 'La cuenta que llama no está autorizada', { status: 403 });
  }
}

/** Solo local: los emuladores no emiten OIDC. `loadRuntime` garantiza que nunca se usa con un proyecto real. */
export class LocalVerifier implements CallerVerifier {
  async verify(): Promise<string> {
    return 'local';
  }
}

export function createCallerVerifier(rt: Runtime, env: NodeJS.ProcessEnv = process.env): CallerVerifier {
  if (rt.isLocal) return new LocalVerifier();
  return new OidcVerifier(
    env.SERVICE_AUDIENCE ?? '',
    (env.ALLOWED_CALLERS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  );
}

export interface InternalCall {
  method?: 'GET' | 'POST';
  path: string;
  body?: unknown;
  timeoutMs?: number;
}

const problemSchema = z.object({ error: z.string(), message: z.string().optional() });

/** Llamadas entre servicios con token OIDC de la cuenta del servicio (Workload Identity). */
export class InternalClient {
  private readonly auth = new GoogleAuth();
  constructor(
    private readonly rt: Runtime,
    private readonly name: string,
    private readonly baseUrl: string,
  ) {}
  async call<T>(schema: z.ZodType<T>, call: InternalCall): Promise<T> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (!this.rt.isLocal) {
      const client = await this.auth.getIdTokenClient(this.baseUrl);
      const h = (await client.getRequestHeaders(this.baseUrl)) as unknown as Headers | Record<string, string>;
      const value = h instanceof Headers ? h.get('authorization') : h.Authorization;
      if (value) headers.authorization = value;
    }
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${call.path}`, {
        method: call.method ?? 'POST',
        headers,
        body: call.method === 'GET' ? undefined : JSON.stringify(call.body ?? {}),
        signal: AbortSignal.timeout(call.timeoutMs ?? 30_000),
      });
    } catch (e) {
      throw new UpstreamError(this.name, null, 'no responde', e);
    }
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const problem = problemSchema.safeParse(data);
      if (problem.success && res.status < 500) {
        throw new BrujulaError(problem.data.error, problem.data.message ?? problem.data.error, { status: res.status });
      }
      throw new UpstreamError(this.name, res.status, `respondió ${res.status}`);
    }
    return schema.parse(data);
  }
}
