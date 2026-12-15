import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

/** Ventana de aceptación del timestamp: ±5 minutos (sección 3.1). */
export const TIMESTAMP_WINDOW_SECONDS = 5 * 60;

export const HEADER_TIMESTAMP = 'x-brujula-timestamp';
export const HEADER_NONCE = 'x-brujula-nonce';
export const HEADER_SIGNATURE = 'x-brujula-signature';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `hex(HMAC-SHA256(secret, timestamp + "." + nonce + "." + rawBody))` (sección 7.1). */
export function sign(secret: string, timestamp: string, nonce: string, rawBody: string | Buffer): string {
  return createHmac('sha256', secret).update(`${timestamp}.${nonce}.`).update(rawBody).digest('hex');
}

export function signedHeaders(
  secret: string,
  rawBody: string,
  opts: { now?: number; nonce?: string } = {},
): Record<string, string> {
  const timestamp = String(Math.floor((opts.now ?? Date.now()) / 1000));
  const nonce = opts.nonce ?? randomUUID();
  return {
    [HEADER_TIMESTAMP]: timestamp,
    [HEADER_NONCE]: nonce,
    [HEADER_SIGNATURE]: sign(secret, timestamp, nonce, rawBody),
  };
}

export type HmacFailure = 'missing_headers' | 'timestamp_out_of_window' | 'invalid_signature';
export type HmacResult = { ok: true; nonce: string } | { ok: false; reason: HmacFailure };

/** Verifica cabeceras, ventana y firma. El nonce repetido lo comprueba quien llama, tras validar la firma. */
export function verifySignature(input: {
  secret: string;
  rawBody: Buffer;
  timestamp: string | undefined;
  nonce: string | undefined;
  signature: string | undefined;
  now?: number;
}): HmacResult {
  const { timestamp, nonce, signature } = input;
  if (!timestamp || !nonce || !signature || !/^\d{1,12}$/.test(timestamp) || !UUID.test(nonce)) {
    return { ok: false, reason: 'missing_headers' };
  }
  const now = Math.floor((input.now ?? Date.now()) / 1000);
  if (Math.abs(now - Number(timestamp)) > TIMESTAMP_WINDOW_SECONDS) {
    return { ok: false, reason: 'timestamp_out_of_window' };
  }
  const expected = Buffer.from(sign(input.secret, timestamp, nonce, input.rawBody), 'hex');
  const received = /^[0-9a-f]{64}$/i.test(signature) ? Buffer.from(signature, 'hex') : Buffer.alloc(0);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return { ok: false, reason: 'invalid_signature' };
  }
  return { ok: true, nonce };
}
