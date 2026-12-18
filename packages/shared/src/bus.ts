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
