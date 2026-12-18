import { PubSub, type Topic as PubSubTopic } from '@google-cloud/pubsub';
import type { PayloadStore } from './blobs.js';
import { envelopeSchema, INLINE_PAYLOAD_LIMIT, type Envelope } from './envelope.js';
import { orderingKeyOf, type Topic } from './topics.js';

export interface PublishOptions {
  /** Destino de una entrega (`data.delivery`): forma parte de la clave de orden y va en los atributos. */
  target?: string;
}

export interface EventBus {
  publish(topic: Topic, event: Envelope, opts?: PublishOptions): Promise<void>;
}

export class PubSubBus implements EventBus {
  private readonly topics = new Map<string, PubSubTopic>();
  constructor(
    project: string,
    private readonly payloads: PayloadStore,
    private readonly client = new PubSub({ projectId: project }),
  ) {}
  async publish(name: Topic, event: Envelope, opts: PublishOptions = {}): Promise<void> {
    const e = await offloadPayload(envelopeSchema.parse(event), this.payloads);
    let topic = this.topics.get(name);
    if (!topic) {
      topic = this.client.topic(name, { messageOrdering: true, batching: { maxMilliseconds: 5 } });
      this.topics.set(name, topic);
    }
    const orderingKey = orderingKeyOf(name, e, opts.target);
    try {
      await topic.publishMessage({
        json: e,
        orderingKey,
        attributes: {
          event_id: e.event_id, customer_id: e.customer_id, tenant_id: e.tenant_id, trace_id: e.trace_id, event_type: e.event_type,
          ...(opts.target ? { target_id: opts.target } : {}),
        },
      });
    } catch (err) {
      // Tras un fallo el cliente bloquea la clave de orden hasta que se reanuda.
      topic.resumePublishing(orderingKey);
      throw err;
    }
  }
  async close(): Promise<void> {
    await this.client.close();
  }
}

export class MemoryBus implements EventBus {
  readonly published: { topic: Topic; event: Envelope; target?: string }[] = [];
  async publish(topic: Topic, event: Envelope, opts: PublishOptions = {}): Promise<void> {
    this.published.push({ topic, event: envelopeSchema.parse(event), ...(opts.target ? { target: opts.target } : {}) });
  }
}

export async function offloadPayload(e: Envelope, payloads: PayloadStore): Promise<Envelope> {
  if (e.payload === undefined) return e;
  if (Buffer.byteLength(JSON.stringify(e.payload)) < INLINE_PAYLOAD_LIMIT) return e;
  const { payload, ...rest } = e;
  return { ...rest, payload_ref: await payloads.put(e.tenant_id, e.event_id, payload) };
}

export async function resolvePayload(e: Envelope, payloads: PayloadStore): Promise<unknown> {
  return e.payload !== undefined ? e.payload : payloads.get(e.payload_ref as string);
}

/** Un mensaje leído de una DLQ: su id, su cuerpo y sus atributos. */
export interface DeadLetter {
  id: string;
  data: Buffer;
  attributes: Record<string, string>;
  publishedAt: string;
}
export interface DeadLetterReader {
  /**
   * Lee lo que haya en la suscripción durante un rato corto, hasta `max` mensajes. Cada uno se confirma solo después
   * de que `handle` termine bien y Pub/Sub lo confirme; si `handle` falla, se devuelve para otra vez.
   */
  drain(subscription: string, max: number, handle: (m: DeadLetter) => Promise<void>): Promise<number>;
}

type PulledMessage = { id: string; data: Buffer; attributes: Record<string, string>; publishTime: Date; ackWithResponse(): Promise<unknown>; nack(): void };

/** Lectura con la suscripción en streaming: abre, recoge lo que llega en `windowMs`, procesa, confirma y cierra. */
export class PubSubDeadLetterReader implements DeadLetterReader {
  constructor(
    project: string,
    private readonly windowMs = 2_000,
    private readonly client = new PubSub({ projectId: project }),
  ) {}
  async drain(subscription: string, max: number, handle: (m: DeadLetter) => Promise<void>): Promise<number> {
    const sub = this.client.subscription(subscription, { flowControl: { maxMessages: max, allowExcessMessages: false } });
    const got: PulledMessage[] = [];
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, this.windowMs);
        sub.on('message', (m: PulledMessage) => {
          if (got.length >= max) return m.nack();
          got.push(m);
          if (got.length >= max) {
            clearTimeout(timer);
            resolve();
          }
        });
        sub.on('error', (err: unknown) => {
          clearTimeout(timer);
          reject(err);
        });
      });
      let done = 0;
      for (const m of got) {
        try {
          await handle({ id: m.id, data: m.data, attributes: { ...m.attributes }, publishedAt: new Date(m.publishTime).toISOString() });
        } catch (err) {
          m.nack();
          throw err;
        }
        // Con la suscripción aún abierta: cerrar antes perdería la confirmación y el mensaje volvería.
        await m.ackWithResponse();
        done++;
      }
      return done;
    } finally {
      sub.removeAllListeners();
      await sub.close();
    }
  }
  async close(): Promise<void> {
    await this.client.close();
  }
}
