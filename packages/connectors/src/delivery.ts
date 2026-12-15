import { z } from 'zod';
import { API_PRODUCTS, type ApiProduct, type TokenProvider } from '@brujula/shared';
import { ProductApi } from './product-api.js';

/** Máximo de registros por llamada (sección 7.2). */
export const MAX_BATCH = 50;

export interface DeliveryRecord {
  key: string;
  version: number;
  data: Record<string, unknown>;
}

/**
 * TODO(brujula): la sección 7.2 no define la respuesta del lote; se asume un resultado por registro.
 * Confirmar con los equipos de Avocat y Norte.
 */
const batchResponse = z.object({
  results: z.array(
    z.object({ key: z.string(), status: z.enum(['accepted', 'duplicate', 'rejected']), error: z.string().optional() }),
  ),
});
export type DeliveryResult = z.infer<typeof batchResponse>['results'][number] & { http_status: number };

export interface DeliveryAdapter {
  deliver(
    product: ApiProduct,
    tenantId: string,
    object: string,
    records: DeliveryRecord[],
    idempotencyKey: string,
  ): Promise<DeliveryResult[]>;
  exists(product: ApiProduct, tenantId: string, object: string, key: string): Promise<boolean>;
}

/** Un lote entero rechazado por contenido no se arregla reintentando: se trata como registros rechazados. */
const CONTENT_ERRORS = [400, 413, 422];

export class ContractDeliveryAdapter implements DeliveryAdapter {
  private readonly apis: Record<ApiProduct, ProductApi>;
  constructor(baseUrls: Record<ApiProduct, string | undefined>, tokens: TokenProvider) {
    this.apis = Object.fromEntries(API_PRODUCTS.map((p) => [p, new ProductApi(p, baseUrls[p], tokens)])) as Record<
      ApiProduct,
      ProductApi
    >;
  }

  async deliver(
    product: ApiProduct,
    tenantId: string,
    object: string,
    records: DeliveryRecord[],
    idempotencyKey: string,
  ): Promise<DeliveryResult[]> {
    if (records.length > MAX_BATCH) throw new Error(`Lote de más de ${MAX_BATCH} registros`);
    const { status, body } = await this.apis[product].request(
      'PUT',
      `/brujula/v1/tenants/${tenantId}/${object}:batch`,
      'data:write',
      { body: { records }, headers: { 'idempotency-key': idempotencyKey }, accept: CONTENT_ERRORS },
    );
    if (CONTENT_ERRORS.includes(status)) {
      return records.map((r) => ({ key: r.key, status: 'rejected', error: `HTTP ${status}`, http_status: status }));
    }
    const byKey = new Map(batchResponse.parse(body).results.map((r) => [r.key, r]));
    return records.map((r) => ({
      ...(byKey.get(r.key) ?? { key: r.key, status: 'rejected' as const, error: 'sin respuesta para el registro' }),
      http_status: status,
    }));
  }

  async exists(product: ApiProduct, tenantId: string, object: string, key: string): Promise<boolean> {
    const { status } = await this.apis[product].request(
      'GET',
      `/brujula/v1/tenants/${tenantId}/${object}/${encodeURIComponent(key)}`,
      'data:read',
      { accept: [404] },
    );
    return status !== 404;
  }
}
