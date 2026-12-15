import { Timestamp, type Firestore } from '@google-cloud/firestore';
import { z } from 'zod';

const PROCESSED_TTL_MS = 7 * 86_400_000;
const LEASE_MS = 2 * 60_000;
const NONCE_TTL_MS = 15 * 60_000;

const processedSchema = z.object({ status: z.enum(['en_curso', 'hecho']), lease_until: z.number() });
export type Claim = 'nuevo' | 'duplicado' | 'ocupado';

/**
 * `processed_events/{eventId}` por consumidor (sección 6.1). El evento se marca `hecho` solo al terminar bien:
 * si el proceso muere a medias, la reserva caduca y la siguiente entrega de Pub/Sub lo retoma.
 */
export class ProcessedEvents {
  constructor(
    private readonly fs: Firestore,
    private readonly consumer: string,
  ) {}
  private ref(eventId: string) {
    return this.fs.collection('processed_events').doc(`${this.consumer}__${eventId}`);
  }
  async claim(eventId: string): Promise<Claim> {
    const ref = this.ref(eventId);
    return this.fs.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const now = Date.now();
      if (snap.exists) {
        const cur = processedSchema.parse(snap.data());
        if (cur.status === 'hecho') return 'duplicado';
        if (cur.lease_until > now) return 'ocupado';
      }
      tx.set(ref, {
        status: 'en_curso',
        lease_until: now + LEASE_MS,
        expires_at: Timestamp.fromMillis(now + PROCESSED_TTL_MS),
      });
      return 'nuevo';
    });
  }
  async complete(eventId: string): Promise<void> {
    await this.ref(eventId).set({
      status: 'hecho',
      lease_until: 0,
      expires_at: Timestamp.fromMillis(Date.now() + PROCESSED_TTL_MS),
    });
  }
  async release(eventId: string): Promise<void> {
    await this.ref(eventId).delete();
  }
}

export interface NonceStore {
  /** `false` si el nonce ya se había usado en ese ámbito. */
  use(scope: string, nonce: string): Promise<boolean>;
  release(scope: string, nonce: string): Promise<void>;
}

const GRPC_ALREADY_EXISTS = 6;

/** Los nonces viven en Firestore porque Cloud Run escala a varias instancias de `ingress`. */
export class FirestoreNonceStore implements NonceStore {
  constructor(private readonly fs: Firestore) {}
  private ref(scope: string, nonce: string) {
    return this.fs.collection('nonces').doc(`${scope}__${nonce.toLowerCase()}`);
  }
  async use(scope: string, nonce: string): Promise<boolean> {
    try {
      await this.ref(scope, nonce).create({ expires_at: Timestamp.fromMillis(Date.now() + NONCE_TTL_MS) });
      return true;
    } catch (e) {
      if ((e as { code?: number }).code === GRPC_ALREADY_EXISTS) return false;
      throw e;
    }
  }
  async release(scope: string, nonce: string): Promise<void> {
    await this.ref(scope, nonce).delete();
  }
}
