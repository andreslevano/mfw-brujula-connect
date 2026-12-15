import pino, { type DestinationStream, type Logger } from 'pino';
import { maskText, maskValue } from './mask.js';

export type { Logger } from 'pino';

const SEVERITY: Record<string, string> = {
  trace: 'DEBUG',
  debug: 'DEBUG',
  info: 'INFO',
  warn: 'WARNING',
  error: 'ERROR',
  fatal: 'CRITICAL',
};

/** Logger JSON compatible con Cloud Logging. Todo lo que pasa por aquí sale enmascarado. */
export function createLogger(service: string, destination?: DestinationStream): Logger {
  const options = {
    level: process.env.LOG_LEVEL ?? 'info',
    base: { service },
    messageKey: 'message',
    timestamp: () => `,"time":"${new Date().toISOString()}"`,
    // Los serializadores por defecto de pino se saltarían el enmascarado de los errores.
    serializers: { err: (e: unknown) => maskValue(e) },
    formatters: {
      level: (label: string) => ({ severity: SEVERITY[label] ?? 'DEFAULT' }),
      log: (obj: Record<string, unknown>) => maskValue(obj) as Record<string, unknown>,
    },
    hooks: {
      logMethod(this: Logger, args: Parameters<Logger['info']>, method: (...a: unknown[]) => void) {
        const out = args.map((a: unknown) =>
          typeof a === 'string' ? maskText(a) : a instanceof Error ? { err: a } : a,
        );
        // Sin mensaje explícito, pino copiaría el del error tal cual, sin pasar por el enmascarado.
        const err = out.length === 1 ? (out[0] as { err?: unknown } | null)?.err : undefined;
        if (err instanceof Error) out.push(maskText(err.message));
        method.apply(this, out);
      },
    },
  };
  const file = process.env.BRUJULA_LOG_FILE;
  const out = destination ?? (file ? pino.destination({ dest: file, append: true, mkdir: true, sync: true }) : undefined);
  return out ? pino(options as never, out) : pino(options as never);
}
