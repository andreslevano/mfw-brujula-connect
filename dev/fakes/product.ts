import { randomBytes, randomUUID } from 'node:crypto';
import formbody from './formbody.js';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { signedHeaders } from '@brujula/shared';

interface Stored {
  version: number;
  data: Record<string, unknown>;
}
interface FakeTenant {
  info: Record<string, unknown>;
  revoked: boolean;
  users: Map<string, { role: string; invitation: string }>;
  objects: Map<string, Map<string, Stored>>;
}

/**
 * Producto falso (Avocat o Norte) que cumple el contrato de la sección 7.2: token con scopes, tenants, usuarios,
 * revocación, entrega por lotes idempotente y consulta de existencia.
 */
export class FakeProduct {
  readonly app: FastifyInstance = Fastify({ bodyLimit: 20 * 1024 * 1024, routerOptions: { maxParamLength: 300 } });
  readonly tenants = new Map<string, FakeTenant>();
  readonly batches: { tenant: string; object: string; records: number; idempotencyKey: string }[] = [];
  private readonly tokens = new Map<string, { scopes: string[]; until: number }>();
  private readonly idempotency = new Map<string, unknown>();
  down = false;
  /** Para tests: claves que el producto rechaza. */
  readonly rejectKeys = new Set<string>();
  /** Si está, calcula una huella por cada material nuevo y la devuelve por webhook (como Norte). */
  results: { url: string; secret: string; delayMs: number } | null = null;
  autoResults = true;

  constructor(
    readonly name: string,
    private readonly client: { client_id: string; client_secret: string },
  ) {
    const app = this.app;
    app.register(formbody);
    app.addHook('onRequest', async (req, reply) => {
      if (this.down && !req.url.startsWith('/_dev/')) return reply.code(503).send({ error: 'unavailable' });
    });

    app.post<{ Body: Record<string, string> }>('/oauth/token', async (req, reply) => {
      const b = req.body;
      if (b.grant_type !== 'client_credentials' || b.client_id !== client.client_id || b.client_secret !== this.client.client_secret) {
        return reply.code(401).send({ error: 'invalid_client' });
      }
      const access_token = `test-only-${randomBytes(12).toString('hex')}`;
      this.tokens.set(access_token, { scopes: String(b.scope ?? '').split(' '), until: Date.now() + 600_000 });
      return { access_token, token_type: 'Bearer', expires_in: 600, scope: b.scope };
    });

    app.post<{ Body: Record<string, unknown> }>('/brujula/v1/tenants', async (req, reply) => {
      if (!this.allowed(req, reply, 'provision:write')) return reply;
      const id = String(req.body.tenant_id);
      const existing = this.tenants.get(id);
      if (existing) {
        existing.revoked = false;
        existing.info = req.body;
        return { tenant_id: id, product_tenant_id: this.localId(id) };
      }
      this.tenants.set(id, { info: req.body, revoked: false, users: new Map(), objects: new Map() });
      return reply.code(201).send({ tenant_id: id, product_tenant_id: this.localId(id) });
    });

    app.post<{ Params: { id: string }; Body: { email: string; role: string } }>('/brujula/v1/tenants/:id/users', async (req, reply) => {
      if (!this.allowed(req, reply, 'users:write')) return reply;
      const t = this.tenants.get(req.params.id);
      if (!t) return reply.code(404).send({ error: 'not_found' });
      if (t.users.has(req.body.email)) return { email: req.body.email };
      t.users.set(req.body.email, { role: req.body.role, invitation: randomUUID() });
      return reply.code(201).send({ email: req.body.email, invitation: 'single-use' });
    });

    app.post<{ Params: { id: string } }>('/brujula/v1/tenants/:id/revoke', async (req, reply) => {
      if (!this.allowed(req, reply, 'access:revoke')) return reply;
      const t = this.tenants.get(req.params.id);
      if (!t) return reply.code(404).send({ error: 'not_found' });
      t.revoked = true;
      t.users.clear();
      return { revoked: true };
    });

    // `{object}:batch` llega como un solo segmento de la ruta.
    app.put<{ Params: { id: string; objectBatch: string }; Body: { records: { key: string; version: number; data: Record<string, unknown> }[] } }>(
      '/brujula/v1/tenants/:id/:objectBatch',
      async (req, reply) => {
        if (!this.allowed(req, reply, 'data:write')) return reply;
        const object = /^([a-z_]+):batch$/.exec(req.params.objectBatch)?.[1];
        const idem = req.headers['idempotency-key'];
        const t = this.tenants.get(req.params.id);
        if (!object || typeof idem !== 'string') return reply.code(400).send({ error: 'bad_request' });
        if (!t) return reply.code(404).send({ error: 'not_found' });
        if (t.revoked) return reply.code(403).send({ error: 'revoked' });
        const { records } = req.body;
        if (!Array.isArray(records) || records.length < 1 || records.length > 50) return reply.code(413).send({ error: 'batch_size' });
        const cacheKey = `${req.params.id}|${object}|${idem}`;
        if (this.idempotency.has(cacheKey)) return this.idempotency.get(cacheKey);

        this.batches.push({ tenant: req.params.id, object, records: records.length, idempotencyKey: idem });
        let table = t.objects.get(object);
        if (!table) t.objects.set(object, (table = new Map()));
        const fresh: string[] = [];
        const results = records.map((r) => {
          if (this.rejectKeys.has(r.key)) return { key: r.key, status: 'rejected', error: 'rechazo de prueba' };
          const cur = table.get(r.key);
          if (cur && (r.version < cur.version || (r.version === cur.version && JSON.stringify(cur.data) === JSON.stringify(r.data)))) {
            return { key: r.key, status: 'duplicate' };
          }
          table.set(r.key, { version: r.version, data: r.data });
          fresh.push(r.key);
          return { key: r.key, status: 'accepted' };
        });
        const body = { results };
        this.idempotency.set(cacheKey, body);
        if (object === 'material' && this.results && this.autoResults) {
          // El resultado automático puede salir cuando el entorno ya se está cerrando: un fallo aquí no debe tumbar el proceso.
          for (const key of fresh.slice(0, 5)) {
            setTimeout(() => void this.sendFootprint(req.params.id, key).catch(() => undefined), this.results.delayMs);
          }
        }
        return body;
      },
    );

    app.get<{ Params: { id: string; object: string; key: string } }>('/brujula/v1/tenants/:id/:object/:key', async (req, reply) => {
      if (!this.allowed(req, reply, 'data:read')) return reply;
      const found = this.record(req.params.id, req.params.object, req.params.key);
      return found ? { key: req.params.key, version: found.version } : reply.code(404).send({ error: 'not_found' });
    });

    // Solo desarrollo: simula una caída del producto (flujo A con fallo parcial).
    app.route({
      method: 'POST',
      url: '/_dev/down/:state',
      handler: async (req) => ({ down: (this.down = (req.params as { state: string }).state === 'on') }),
    });
  }

  record(tenant: string, object: string, key: string): Stored | undefined {
    return this.tenants.get(tenant)?.objects.get(object)?.get(key);
  }
  count(tenant: string, object: string): number {
    return this.tenants.get(tenant)?.objects.get(object)?.size ?? 0;
  }

  /** Publica la huella de un material con la firma del producto. */
  async sendFootprint(tenant: string, key: string, data: Record<string, unknown> = {}, version = Date.now()): Promise<number> {
    if (!this.results) throw new Error('Este producto no devuelve resultados');
    const weight = Number(this.record(tenant, 'material', key)?.data.peso_kg ?? 1);
    const raw = JSON.stringify({
      tenant_id: tenant,
      object: 'huella',
      key,
      version,
      occurred_at: new Date().toISOString(),
      data: {
        kg_co2e: Math.round(weight * 2.4 * 1000) / 1000,
        l_agua: Math.round(weight * 120),
        metodologia: 'ISO 14067 (ejemplo)',
        calculado_en: new Date().toISOString(),
        ...data,
      },
    });
    const res = await fetch(this.results.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...signedHeaders(this.results.secret, raw) },
      body: raw,
    });
    return res.status;
  }

  private localId(id: string): string {
    return `${id}_${this.name.slice(0, 3)}`;
  }
  private allowed(req: FastifyRequest, reply: FastifyReply, scope: string): boolean {
    const t = this.tokens.get(/^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '');
    if (!t || t.until < Date.now()) {
      void reply.code(401).send({ error: 'invalid_token' });
      return false;
    }
    if (!t.scopes.includes(scope)) {
      void reply.code(403).send({ error: 'insufficient_scope' });
      return false;
    }
    return true;
  }
}
