import {
  conflict,
  envelopeSchema,
  notFound,
  TOPICS,
  type Db,
  type DeadLetterReader,
  type EventBus,
  type FailedMessage,
  type Logger,
  type PayloadStore,
  type Topic,
} from '@brujula/shared';
import { createHash } from 'node:crypto';

const iso = (): string => new Date().toISOString();
/** Lo que se puede reenviar desde la consola: los datos. Las altas y bajas (`control.cliente`) las lleva la plataforma. */
export const REPLAYABLE = TOPICS.filter((t) => t.startsWith('data.'));
const isReplayable = (t: string): t is Topic => (REPLAYABLE as readonly string[]).includes(t);
const PER_TOPIC = 100;

/**
 * Entregas fallidas: lo que agotó sus 10 intentos y acabó en una DLQ. El job lo recoge (Storage para el sobre,
 * Firestore para los metadatos), avisa y confirma; desde la consola, cada cliente reenvía o descarta lo suyo.
 */
export class FailedMessages {
  constructor(private readonly d: { db: Db; bus: EventBus; payloads: PayloadStore; reader: DeadLetterReader; logger: Logger }) {}

  async collect(): Promise<{ collected: number }> {
    let collected = 0;
    for (const topic of TOPICS) {
      collected += await this.d.reader.drain(`${topic}-dlq-sub`, PER_TOPIC, (m) => this.store(topic, m.id, m.data, m.attributes, m.publishedAt));
    }
    if (collected) this.d.logger.error({ alert: 'failed_messages', count: collected }, 'mensajes fallidos por revisar');
    return { collected };
  }

  private async store(topic: Topic, messageId: string, data: Buffer, attributes: Record<string, string>, failedAt: string): Promise<void> {
    let json: unknown = null;
    try {
      json = JSON.parse(data.toString('utf8'));
    } catch {
      json = null;
    }
    const env = envelopeSchema.safeParse(json);
    const e = env.success ? env.data : null;
    const eventId = e?.event_id ?? attributes.event_id ?? createHash('sha256').update(data).digest('hex').slice(0, 32);
    const target = attributes.target_id ?? null;
    const id = [topic, eventId, target ?? '-'].join('__').replace(/[^\w.-]/g, '_');
    // El sobre entero, con lo que lleve del ERP, solo en Storage; aquí, la referencia.
    const ref = await this.d.payloads.put(e?.tenant_id ?? 'sin_cliente', `fallido-${createHash('sha256').update(id).digest('hex').slice(0, 40)}`, {
      topic, attributes, data: data.toString('base64'),
    });
    const doc = this.d.db.failedMessages.doc(id);
    await this.d.db.fs.runTransaction(async (tx) => {
      const cur = (await tx.get(doc)).data();
      // El mismo mensaje entregado otra vez: ya está contado.
      if (cur?.last_message_id === messageId) return;
      const next: FailedMessage = {
        topic,
        event_id: eventId,
        event_type: e?.event_type ?? attributes.event_type ?? null,
        customer_id: e?.customer_id ?? null,
        tenant_id: e?.tenant_id ?? null,
        object: e?.object ?? null,
        object_key: e?.object_key ?? null,
        target_id: target,
        source_id: e?.source_id ?? null,
        first_failed_at: cur?.first_failed_at ?? failedAt,
        last_failed_at: failedAt,
        times: (cur?.times ?? 0) + 1,
        last_message_id: messageId,
        status: 'pendiente',
        payload_ref: ref,
        decided_by: null,
        decided_at: null,
      };
      tx.set(doc, next);
    });
  }

  /** El cliente sale de la sesión: lo de otro responde como si no existiera. */
  private async own(id: string, customerId: string): Promise<FailedMessage> {
    const m = (await this.d.db.failedMessages.doc(id).get()).data();
    if (!m || m.customer_id !== customerId) throw notFound('El mensaje');
    return m;
  }

  /** Vuelve a publicar el mensaje tal cual en su topic, con su destino: el consumidor lo procesa como la primera vez. */
  async replay(id: string, customerId: string, actor: string): Promise<void> {
    const m = await this.own(id, customerId);
    if (m.status !== 'pendiente') throw conflict('Este mensaje ya está decidido');
    if (!isReplayable(m.topic)) throw conflict('Este mensaje lo reenvía la plataforma');
    if (!m.payload_ref) throw conflict('No se guardó el mensaje: no se puede reenviar');
    const stored = (await this.d.payloads.get(m.payload_ref)) as { data: string };
    const event = envelopeSchema.parse(JSON.parse(Buffer.from(stored.data, 'base64').toString('utf8')));
    if (event.customer_id !== customerId) throw notFound('El mensaje');
    await this.mark(id, 'reenviado', actor);
    await this.d.bus.publish(m.topic, event, m.target_id ? { target: m.target_id } : {});
  }

  async discard(id: string, customerId: string, actor: string): Promise<void> {
    const m = await this.own(id, customerId);
    if (m.status !== 'pendiente') throw conflict('Este mensaje ya está decidido');
    await this.mark(id, 'descartado', actor);
  }

  private async mark(id: string, status: 'reenviado' | 'descartado', actor: string): Promise<void> {
    const doc = this.d.db.failedMessages.doc(id);
    await this.d.db.fs.runTransaction(async (tx) => {
      const cur = (await tx.get(doc)).data();
      if (!cur || cur.status !== 'pendiente') throw conflict('Este mensaje ya está decidido');
      tx.update(doc, { status, decided_by: actor, decided_at: iso() });
    });
  }
}
