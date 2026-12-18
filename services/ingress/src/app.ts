import rateLimit from '@fastify/rate-limit';
import { OBJECT_BY_MODEL } from '@brujula/canonical-model';
import {
  buildEnvelope,
  createServer,
  hashObject,
  HEADER_NONCE,
  HEADER_SIGNATURE,
  HEADER_TIMESTAMP,
  MFW_CUSTOMER_ID,
  newEventId,
  newTraceId,
  RESULT_PRODUCTS,
  secretNames,
  sha256Hex,
  tenantIdSchema,
  verifySignature,
  type CachedSecretReader,
  type CustomerRegistry,
  type Db,
  type EventBus,
  type LineageStore,
  type Logger,
  type NewEnvelope,
  type NonceStore,
  type PayloadStore,
  type Topic,
} from '@brujula/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z, type ZodType } from 'zod';
import { erpNotice, noticeDate, noticeVersion, odooMfwNotice, productNotice } from './notices.js';
import { SYSTEM_ID, type SourceRegistry } from './sources.js';

/** El aviso es mínimo: más de 64 KB es un cuerpo inválido. */
export const MAX_BODY_BYTES = 64 * 1024;

export interface IngressDeps {
  logger: Logger;
  bus: EventBus;
  secrets: Pick<CachedSecretReader, 'get'>;
  nonces: NonceStore;
  lineage: LineageStore;
  /** Registro cliente final → cliente: el `customer_id` del sobre sale de aquí, nunca del cuerpo (ADR 0026). */
  customers: Pick<CustomerRegistry, 'customerOf'>;
  /** Sistemas de origen de `/hooks/source/{id}`. */
  sources: Pick<SourceRegistry, 'get'>;
  /** Cuarentena del intento con tenant ajeno (regla 4). */
  quarantineForeignTenant: (input: { customerId: string; tenantId: string; traceId: string; objectKey: string; body: unknown }) => Promise<void>;
  rateLimitPerMinute?: number;
  /** Proxies de confianza delante del servicio: 0 en local, 1 tras el load balancer. */
  trustedProxies?: number;
}

type Accepted = Pick<NewEnvelope, 'event_type' | 'tenant_id' | 'object' | 'object_key' | 'version' | 'origin' | 'occurred_at' | 'payload'>;

/** El load balancer añade `<ip cliente>, <ip del balanceador>`; lo anterior lo pudo escribir quien llama. */
export function clientIp(req: Pick<FastifyRequest, 'headers' | 'ip'>, trustedProxies: number): string {
  if (trustedProxies === 0) return req.ip;
  const xff = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return xff[xff.length - 1 - trustedProxies] ?? req.ip;
}

export async function buildIngress(deps: IngressDeps): Promise<FastifyInstance> {
  const app = createServer(deps.logger, {
    bodyLimit: MAX_BODY_BYTES,
    mapError: (code) => {
      if (code === 413) return { status: 400, error: 'body_too_large', message: 'El cuerpo supera 64 KB' };
      if (code === 429) return { status: 429, error: 'rate_limited', message: 'Demasiadas peticiones' };
      return null;
    },
  });

  await app.register(rateLimit, {
    max: deps.rateLimitPerMinute ?? 600,
    timeWindow: 60_000,
    keyGenerator: (req) => `${req.routeOptions.url ?? ''}|${clientIp(req, deps.trustedProxies ?? 0)}`,
    allowList: (req) => req.routeOptions.url === '/healthz',
  });

  // La firma se calcula sobre los bytes recibidos, así que el cuerpo llega sin interpretar.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));

  async function reject(
    reply: FastifyReply,
    info: { status: number; code: string; traceId: string; scope: string; tenantId: string | null },
  ): Promise<FastifyReply> {
    deps.logger.warn({ code: info.code, scope: info.scope, tenant_id: info.tenantId, trace_id: info.traceId }, 'webhook rechazado');
    await deps.lineage
      .record([
        {
          component: 'ingress',
          action: 'webhook_rechazado',
          result: info.code,
          trace_id: info.traceId,
          tenant_id: info.tenantId,
          target_system: info.scope,
          http_status: info.status,
          actor: info.scope,
        },
      ])
      .catch((err: unknown) => deps.logger.error({ err }, 'no se pudo registrar el rechazo'));
    return reply.code(info.status).send({ error: info.code });
  }

  async function handle<T>(
    req: FastifyRequest,
    reply: FastifyReply,
    route: {
      topic: Topic;
      scope: string;
      /** Varias durante el solape tras rotar una firma: vale cualquiera de ellas. */
      secretName: string | readonly string[];
      tenantId: string | null;
      /** Sistema de origen de la ruta, para el sobre (plan, PR 7). */
      sourceId?: string;
      schema: ZodType<T>;
      toEvent: (notice: T) => Accepted;
      /** Cliente del aviso según el registro; `null` si su cliente final no existe o no puede usar esta ruta. */
      customerOf: (event: Accepted) => Promise<string | null>;
    },
  ): Promise<FastifyReply> {
    const traceId = newTraceId();
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const no = (status: number, code: string): Promise<FastifyReply> =>
      reject(reply, { status, code, traceId, scope: route.scope, tenantId: route.tenantId });
    const header = (name: string): string | undefined => {
      const v = req.headers[name];
      return typeof v === 'string' ? v : undefined;
    };

    const names = typeof route.secretName === 'string' ? [route.secretName] : route.secretName;
    const secrets = (await Promise.all(names.map((n) => deps.secrets.get(n)))).filter((v): v is string => !!v);
    // Con un emisor desconocido se verifica igual, contra un secreto al azar: la respuesta no revela si existe.
    const verify = (secret: string) =>
      verifySignature({ secret, rawBody, timestamp: header(HEADER_TIMESTAMP), nonce: header(HEADER_NONCE), signature: header(HEADER_SIGNATURE) });
    const checks = (secrets.length ? secrets : [newTraceId()]).map(verify);
    const check = checks.find((c) => c.ok) ?? (checks[0] as (typeof checks)[number]);
    if (!check.ok) {
      return check.reason === 'timestamp_out_of_window' ? no(422, check.reason) : no(401, 'invalid_signature');
    }

    let json: unknown;
    try {
      json = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return no(400, 'invalid_body');
    }
    const notice = route.schema.safeParse(json);
    if (!notice.success) return no(400, 'invalid_body');

    const accepted = route.toEvent(notice.data);
    const customerId = await route.customerOf(accepted);
    if (!customerId) return no(400, 'unknown_tenant');

    const claimed = (notice.data as { tenant_id?: string }).tenant_id;
    if (route.tenantId && claimed !== undefined && claimed !== route.tenantId) {
      await deps.quarantineForeignTenant({
        customerId,
        tenantId: route.tenantId,
        traceId,
        objectKey: String((json as { id?: unknown }).id ?? 'aviso'),
        body: json,
      });
      return no(401, 'tenant_mismatch');
    }

    if (!(await deps.nonces.use(route.scope, check.nonce))) return no(409, 'nonce_reused');

    const event = buildEnvelope({
      ...accepted, customer_id: customerId, event_id: newEventId(), trace_id: traceId, ...(route.sourceId ? { source_id: route.sourceId } : {}),
    });
    try {
      await deps.bus.publish(route.topic, event);
    } catch (err) {
      // Sin publicar no hay 202: se libera el nonce para que el emisor pueda repetir el mismo envío.
      await deps.nonces.release(route.scope, check.nonce);
      deps.logger.error({ err, trace_id: traceId }, 'no se pudo publicar el evento');
      return reply.code(503).send({ error: 'unavailable' });
    }
    await deps.lineage
      .record([
        {
          component: 'ingress',
          action: 'recepcion',
          result: 'aceptado',
          trace_id: traceId,
          event_id: event.event_id,
          customer_id: event.customer_id,
          tenant_id: event.tenant_id,
          object: event.object,
          object_key: event.object_key,
          target_system: route.topic,
          http_status: 202,
          payload_sha256: sha256Hex(rawBody),
          actor: route.scope,
        },
      ])
      .catch((err: unknown) => deps.logger.error({ err, trace_id: traceId }, 'no se pudo registrar la recepción'));
    return reply.code(202).send({ event_id: event.event_id, trace_id: traceId });
  }

  app.post('/hooks/odoo-mfw', (req, reply) =>
    handle(req, reply, {
      topic: 'control.cliente',
      scope: 'odoo-mfw',
      secretName: secretNames.odooMfwWebhook,
      tenantId: null,
      schema: odooMfwNotice,
      toEvent: (n) => ({
        event_type: 'control.cliente.changed',
        // El tenant aún puede no existir: el orquestador lo resuelve por el id del partner (ADR 0013).
        tenant_id: `tn_odoo-mfw-partner-${n.id}`,
        object: 'cliente',
        object_key: String(n.id),
        version: noticeVersion(n),
        origin: 'odoo_mfw',
        occurred_at: noticeDate(n),
        payload: n,
      }),
      // Odoo MFW es el origen de control de MobilityForWork: sus avisos son siempre de ese cliente.
      customerOf: async () => MFW_CUSTOMER_ID,
    }),
  );

  app.post<{ Params: { tenantId: string } }>('/hooks/erp/:tenantId', async (req, reply) => {
    const tenant = tenantIdSchema.safeParse(req.params.tenantId);
    if (!tenant.success) {
      return reject(reply, { status: 401, code: 'invalid_signature', traceId: newTraceId(), scope: 'erp', tenantId: null });
    }
    const tenantId = tenant.data;
    return handle(req, reply, {
      topic: 'data.erp.changed',
      scope: `erp-${tenantId}`,
      secretName: secretNames.erpWebhook(tenantId),
      tenantId,
      schema: erpNotice,
      toEvent: (n) => ({
        event_type: 'data.erp.changed',
        tenant_id: tenantId,
        object: OBJECT_BY_MODEL[n.model] as string,
        object_key: String(n.id),
        version: noticeVersion(n),
        origin: n.origin === 'brujula' ? 'brujula' : 'erp',
        occurred_at: noticeDate(n),
        payload: { ...n, tenant_id: tenantId },
      }),
      customerOf: () => deps.customers.customerOf(tenantId),
    });
  });

  // Orígenes configurados por cada cliente (plan, PR 7): cliente, cliente final y firmas salen del sistema.
  app.post<{ Params: { systemId: string } }>('/hooks/source/:systemId', async (req, reply) => {
    const id = req.params.systemId;
    const source = await deps.sources.get(id);
    const tenantId = source?.tenant_id ?? null;
    return handle(req, reply, {
      topic: 'data.erp.changed',
      scope: `source-${SYSTEM_ID.test(id) ? id : 'desconocido'}`,
      // Sin sistema se verifica contra un secreto al azar: la respuesta no dice si existe.
      secretName: source?.secret_refs ?? [],
      tenantId,
      sourceId: source ? id : undefined,
      schema: erpNotice,
      toEvent: (n) => ({
        event_type: 'data.erp.changed',
        tenant_id: tenantId ?? '',
        object: OBJECT_BY_MODEL[n.model] as string,
        object_key: String(n.id),
        version: noticeVersion(n),
        origin: n.origin === 'brujula' ? 'brujula' : 'erp',
        occurred_at: noticeDate(n),
        payload: { ...n, tenant_id: tenantId },
      }),
      // El cliente final tiene que seguir siendo del dueño del sistema.
      customerOf: async () => (source && (await deps.customers.customerOf(source.tenant_id)) === source.customer_id ? source.customer_id : null),
    });
  });

  app.post<{ Params: { product: string } }>('/hooks/product/:product', async (req, reply) => {
    const product = z.enum(RESULT_PRODUCTS).safeParse(req.params.product);
    if (!product.success) {
      return reject(reply, { status: 401, code: 'invalid_signature', traceId: newTraceId(), scope: 'product', tenantId: null });
    }
    return handle(req, reply, {
      topic: 'data.resultado',
      scope: `product-${product.data}`,
      secretName: secretNames.productWebhook(product.data),
      tenantId: null,
      schema: productNotice,
      toEvent: (n) => ({
        event_type: 'data.resultado.changed',
        tenant_id: n.tenant_id,
        object: n.object,
        object_key: n.key,
        version: n.version,
        origin: `product:${product.data}`,
        occurred_at: n.occurred_at,
        payload: n.data,
      }),
      // Los productos son de MobilityForWork (C9): un resultado para un cliente final de otro cliente no entra.
      customerOf: async (e) => ((await deps.customers.customerOf(e.tenant_id)) === MFW_CUSTOMER_ID ? MFW_CUSTOMER_ID : null),
    });
  });

  return app;
}

export function payloadName(body: unknown, traceId: string): string {
  return `seg-${traceId}-${hashObject(body).slice(0, 8)}`;
}

/** Guarda el intento con tenant ajeno en la cuarentena del tenant cuya credencial se usó. */
export function firestoreForeignTenantQuarantine(db: Db, payloads: PayloadStore): IngressDeps['quarantineForeignTenant'] {
  return async ({ customerId, tenantId, traceId, objectKey, body }) => {
    const now = new Date().toISOString();
    const payload_ref = await payloads.put(tenantId, payloadName(body, traceId), body);
    await db.quarantine.doc(`${tenantId}__seg__${traceId}`).set({
      customer_id: customerId,
      tenant_id: tenantId,
      object: 'aviso',
      object_key: objectKey,
      product: null,
      rule_id: 'Q01',
      message: 'El aviso declara un tenant distinto al de la credencial con la que se firmó',
      payload_ref,
      event: null,
      ai_suggestion: null,
      cause_group: 'Tenant no coincide',
      status: 'abierta',
      created_at: now,
      updated_at: now,
      resolved_by: null,
    });
  };
}
