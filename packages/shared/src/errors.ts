/** Error de dominio con código estable. `retryable` decide si Pub/Sub debe volver a entregar. */
export class BrujulaError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly options: { status?: number; retryable?: boolean; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = 'BrujulaError';
  }
  get status(): number {
    return this.options.status ?? 500;
  }
  get retryable(): boolean {
    return this.options.retryable ?? false;
  }
}

/** Fallo al llamar a un sistema externo (producto u Odoo). 5xx, 408, 429 y red son reintentables. */
export class UpstreamError extends BrujulaError {
  constructor(
    readonly system: string,
    readonly httpStatus: number | null,
    message: string,
    cause?: unknown,
  ) {
    super('upstream_error', `${system}: ${message}`, {
      status: 502,
      retryable: httpStatus === null || httpStatus >= 500 || httpStatus === 408 || httpStatus === 429,
      cause,
    });
    this.name = 'UpstreamError';
  }
}

export const notFound = (what: string): BrujulaError =>
  new BrujulaError('not_found', `${what} no existe`, { status: 404 });
export const conflict = (message: string): BrujulaError =>
  new BrujulaError('conflict', message, { status: 409 });
export const invalid = (message: string): BrujulaError =>
  new BrujulaError('invalid', message, { status: 400 });

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Por nombre y no con `instanceof`: Next empaqueta este módulo más de una vez y cada copia tiene su clase. */
export const isBrujulaError = (e: unknown): e is BrujulaError =>
  e instanceof Error && (e.name === 'BrujulaError' || e.name === 'UpstreamError') && 'code' in e;
