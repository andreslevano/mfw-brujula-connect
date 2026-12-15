import { createHash, timingSafeEqual } from 'node:crypto';
import type { Db } from '@brujula/shared';
import { Timestamp } from 'firebase-admin/firestore';

type Firestore = Db['fs'];

/**
 * Alta de cuentas desde la web con el código de invitación de MFW.
 * Un código de 4 cifras solo tiene 10.000 valores: lo que lo hace aceptable son los límites de intentos,
 * por IP y en total, y que la cuenta nace sin rol (`pending`) y no ve nada hasta que un admin la activa.
 */
export const INVITE_CODE = /^\d{4}$/;
export const SIGNUP_LIMITS = { perIp: 5, global: 30, windowMs: 3_600_000 } as const;

/** Comparación en tiempo constante. Si el código guardado no tiene 4 cifras, el registro está cerrado. */
export function inviteCodeMatches(given: string, expected: string | null): boolean {
  if (!expected || !INVITE_CODE.test(expected) || !INVITE_CODE.test(given)) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

/** No se guarda la IP: solo un hash, que caduca con la ventana. */
export function ipKey(forwardedFor: string | null): string {
  const ip = forwardedFor?.split(',')[0]?.trim() || 'desconocida';
  return `ip-${createHash('sha256').update(`brujula-signup:${ip}`).digest('hex').slice(0, 32)}`;
}

interface Counter { failures: number; window_start: number }

/** Cuenta los códigos fallidos en `signup_attempts` (con TTL). Solo cuentan los fallos. */
export class SignupLimiter {
  constructor(
    private readonly fs: Firestore,
    private readonly now: () => number = Date.now,
  ) {}

  private ref(id: string) {
    return this.fs.collection('signup_attempts').doc(id);
  }

  private live(c: Partial<Counter> | undefined): number {
    if (!c || typeof c.failures !== 'number' || typeof c.window_start !== 'number') return 0;
    return this.now() - c.window_start < SIGNUP_LIMITS.windowMs ? c.failures : 0;
  }

  async blocked(ip: string): Promise<boolean> {
    const [own, all] = await Promise.all([this.ref(ip).get(), this.ref('global').get()]);
    return this.live(own.data()) >= SIGNUP_LIMITS.perIp || this.live(all.data()) >= SIGNUP_LIMITS.global;
  }

  async fail(ip: string): Promise<void> {
    await this.fs.runTransaction(async (tx) => {
      const refs = [this.ref(ip), this.ref('global')];
      const snaps = await Promise.all(refs.map((r) => tx.get(r)));
      const now = this.now();
      refs.forEach((r, i) => {
        const current = snaps[i]?.data() as Partial<Counter> | undefined;
        const failures = this.live(current);
        tx.set(r, {
          failures: failures + 1,
          window_start: failures === 0 ? now : (current?.window_start as number),
          expires_at: Timestamp.fromMillis(now + SIGNUP_LIMITS.windowMs * 2),
        });
      });
    });
  }
}
