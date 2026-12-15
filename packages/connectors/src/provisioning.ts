import { z } from 'zod';
import { filterByContract } from '@brujula/canonical-model';
import { API_PRODUCTS, type ApiProduct, type Product, type TokenProvider } from '@brujula/shared';
import { ProductApi } from './product-api.js';

export interface TenantInfo {
  tenant_id: string;
  name: string;
  tax_id: string;
  country: string;
}

/** Interfaz común de provisión. Manglai, Sur y WM Suite no tienen adaptador en la v1: van por tarea manual. */
export interface ProvisioningAdapter {
  readonly product: Product;
  createTenant(tenant: TenantInfo): Promise<{ product_tenant_id: string }>;
  createAdminUser(tenantId: string, email: string): Promise<void>;
  revokeAccess(tenantId: string): Promise<void>;
}

const tenantResponse = z.looseObject({ product_tenant_id: z.string().min(1).optional(), tenant_id: z.string().optional() });

/**
 * Adaptador del contrato 7.2.
 * TODO(brujula): Avocat y Norte aún no exponen este contrato; cuando haya API real, traducirla aquí.
 */
export class ContractProvisioningAdapter implements ProvisioningAdapter {
  constructor(
    readonly product: ApiProduct,
    private readonly api: ProductApi,
  ) {}

  async createTenant(t: TenantInfo): Promise<{ product_tenant_id: string }> {
    // El contrato de datos (9.1) manda también aquí: Norte no recibe el identificador fiscal.
    const allowed =
      filterByContract(this.product, 'cliente', { razon_social: t.name, id_fiscal: t.tax_id, pais: t.country }) ?? {};
    const { body } = await this.api.request('POST', '/brujula/v1/tenants', 'provision:write', {
      body: { tenant_id: t.tenant_id, name: allowed.razon_social, tax_id: allowed.id_fiscal, country: allowed.pais },
    });
    const parsed = tenantResponse.safeParse(body);
    return { product_tenant_id: (parsed.success && parsed.data.product_tenant_id) || t.tenant_id };
  }

  async createAdminUser(tenantId: string, email: string): Promise<void> {
    // La respuesta puede llevar la invitación de un solo uso: no se guarda ni se registra.
    await this.api.request('POST', `/brujula/v1/tenants/${tenantId}/users`, 'users:write', {
      body: { email, role: 'admin' },
    });
  }

  async revokeAccess(tenantId: string): Promise<void> {
    // Un 404 significa que el tenant nunca llegó a crearse: no hay acceso que cortar.
    await this.api.request('POST', `/brujula/v1/tenants/${tenantId}/revoke`, 'access:revoke', { body: {}, accept: [404] });
  }
}

export function createProvisioningAdapters(
  baseUrls: Record<ApiProduct, string | undefined>,
  tokens: TokenProvider,
): Record<ApiProduct, ProvisioningAdapter> {
  return Object.fromEntries(
    API_PRODUCTS.map((p) => [p, new ContractProvisioningAdapter(p, new ProductApi(p, baseUrls[p], tokens))]),
  ) as unknown as Record<ApiProduct, ProvisioningAdapter>;
}
