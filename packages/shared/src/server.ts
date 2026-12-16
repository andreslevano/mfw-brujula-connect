import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance, type FastifyRequest } from 'fastify';
import { z, ZodError } from 'zod';
import type { CallerVerifier } from './auth.js';
import type { CustomerRegistry } from './customers.js';
import type { PayloadStore } from './blobs.js';
import { resolvePayload } from './bus.js';
import { envelopeSchema, type Envelope } from './envelope.js';
import { BrujulaError } from './errors.js';
import type { ProcessedEvents } from './idempotency.js';
import type { Logger } from './logger.js';
import type { Topic } from './topics.js';

export interface ServerOptions {
  bodyLimit?: number;
  /** Respuesta propia para errores de Fastify (p. ej. 413 o 429); `null` usa la general. */
  mapError?: (statusCode: number) => { status: number; error: string; message: string } | null;
}

export function createServer(logger: Logger, opts: ServerOptions = {}): FastifyInstance {
  const app = Fastify({
    loggerInstance: logger as unknown as FastifyBaseLogger,
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: opts.bodyLimit ?? 12 * 1024 * 1024,
  }) as unknown as FastifyInstance;

  app.setErrorHandler((raw, req, reply) => {
    const err = raw as Error & { statusCode?: number };
    if (err instanceof ZodError) {
      const message = err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      return reply.code(400).send({ error: 'invalid', message });
    }
    const mapped = err.statusCode ? opts.mapError?.(err.statusCode) : null;
    if (mapped) return reply.code(mapped.status).send({ error: mapped.error, message: mapped.message });
    const status = err instanceof BrujulaError ? err.status : (err.statusCode ?? 500);
    if (status >= 500) req.log.error({ err, url: req.routeOptions.url }, 'petición fallida');
    const code = err instanceof BrujulaError ? err.code : status < 500 ? 'invalid' : 'internal';
    return reply.code(status).send({ error: code, message: status < 500 ? err.message : 'Error interno' });
  });
  app.get('/healthz', async () => ({ ok: true }));
  return app;
}

/** Protege todas las rutas del ámbito salvo `/healthz`. */
export function requireCaller(app: FastifyInstance, verifier: CallerVerifier): void {
  app.addHook('onRequest', async (req: FastifyRequest) => {
    if (req.routeOptions.url === '/healthz') return;
    await verifier.verify(req.headers.authorization);
  });
}

const pushSchema = z.object({
  message: z.object({ data: z.string(), messageId: z.string().optional() }).passthrough(),
  subscription: z.string().optional(),
  deliveryAttempt: z.number().optional(),
});

export interface PushHandlerDeps {
  logger: Logger;
  processed: ProcessedEvents;
  payloads: PayloadStore;
  /** Registro cliente final → cliente: la pareja del sobre se comprueba en cada salto (ADR 0026). */
  customers: CustomerRegistry;
}

export interface PushOptions {
  /** Solo donde se crean clientes finales (`control.cliente`): admite uno que aún no existe. */
  allowNewTenant?: boolean;
}

/**
 * Ruta push de Pub/Sub. 2xx confirma; cualquier otro código hace que Pub/Sub reintente y, tras 10 intentos,
 * mande el mensaje a la DLQ. Un sobre inválido también falla a propósito: acaba en la DLQ con alerta, no se pierde.
 */
export function registerPush(
  app: FastifyInstance,
  topic: Topic,
  deps: PushHandlerDeps,
  handler: (event: Envelope, payload: unknown, log: Logger) => Promise<void>,
  opts: PushOptions = {},
): void {
  app.post(`/pubsub/${topic}`, async (req, reply) => {
    const push = pushSchema.parse(req.body);
    let event: Envelope;
    try {
      event = envelopeSchema.parse(JSON.parse(Buffer.from(push.message.data, 'base64').toString('utf8')));
    } catch {
      deps.logger.error({ topic, message_id: push.message.messageId }, 'mensaje sin un sobre válido: acabará en la DLQ');
      return reply.code(400).send({ error: 'invalid_envelope' });
    }
    const log = deps.logger.child({ topic, trace_id: event.trace_id, customer_id: event.customer_id, tenant_id: event.tenant_id, event_id: event.event_id });
    const scope = await deps.customers.check(event);
    if (scope === 'ajeno' || (scope === 'nuevo' && !opts.allowNewTenant)) {
      // Se confirma para que no se reintente: no se procesa nada y queda el evento de seguridad.
      log.error({ alert: 'security_event', code: scope === 'ajeno' ? 'cliente_ajeno' : 'cliente_final_desconocido' }, 'evento con un cliente que no corresponde: descartado');
      return reply.code(204).send();
    }
    const claim = await deps.processed.claim(event.event_id);
    if (claim === 'duplicado') {
      log.info('evento duplicado descartado');
      return reply.code(204).send();
    }
    if (claim === 'ocupado') return reply.code(409).send({ error: 'in_progress', message: 'Evento en proceso' });
    try {
      await handler(event, await resolvePayload(event, deps.payloads), log);
    } catch (err) {
      await deps.processed.release(event.event_id);
      log.error({ err, attempt: push.deliveryAttempt }, 'evento no procesado; Pub/Sub lo reintentará');
      throw err;
    }
    await deps.processed.complete(event.event_id);
    return reply.code(204).send();
  });
}

/** Escucha en 127.0.0.1 en local y en 0.0.0.0 en Cloud Run, y cierra ordenadamente con SIGTERM. */
export async function listen(app: FastifyInstance, port: number, isLocal: boolean): Promise<void> {
  const stop = (): void => void app.close().then(() => process.exit(0));
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  await app.listen({ port, host: isLocal ? '127.0.0.1' : '0.0.0.0' });
}
