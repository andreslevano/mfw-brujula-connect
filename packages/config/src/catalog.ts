import { ENTITIES, MASTER_ENTITIES, type Entity } from '@brujula/canonical-model';
import { CATALOG, visibleTo, type CatalogEntry } from '@brujula/shared/catalog';
import { z } from 'zod';

/**
 * Catálogo de tipos de conector (ADR 0021 y 0024): qué papel puede tener cada tipo, qué objetos admite y qué
 * configuración pide. Es metadato; la implementación de cada tipo (lectura, entrega, prueba) es un plugin de
 * `@brujula/connectors` que se registra con el mismo `id`. Un tipo nuevo es código; un sistema nuevo, solo datos.
 *
 * Los ids son los `type` del catálogo de `@brujula/shared/catalog`, que dice el estado (LIVE, WAITING_API, PLANNED) y
 * qué clientes ven cada ficha: un test comprueba que todo tipo de aquí tiene su ficha.
 */
export const AUTH_METHODS = ['api_key', 'oauth_client_credentials', 'hmac', 'ninguna'] as const;
export type AuthMethod = (typeof AUTH_METHODS)[number];

/** Solo HTTPS, salvo en local (`allowHttp`), donde los servidores falsos van por HTTP. */
export const endpointUrl = (allowHttp: boolean) =>
  z
    .url()
    .max(500)
    .refine((u) => {
      const p = new URL(u).protocol;
      return p === 'https:' || (allowHttp && p === 'http:');
    }, 'La URL tiene que ser https');

export interface ConnectorTypeMeta {
  id: string;
  label: string;
  /** `provision`: el producto solo recibe altas y bajas de cuentas, no datos (ADR 0024). */
  roles: readonly ('source' | 'target' | 'provision')[];
  auth: readonly AuthMethod[];
  entities: { read: readonly Entity[]; deliver: readonly Entity[]; returns: readonly Entity[] };
  /** Por qué no se puede usar como destino de datos, para la interfaz. */
  note?: string;
  config: (allowHttp: boolean) => z.ZodType<Record<string, unknown>>;
}

const none = (_allowHttp: boolean): z.ZodType<Record<string, unknown>> => z.strictObject({});
const PROVISION_ONLY = 'Sin API de datos. Cuando exponga un endpoint, se conecta con un webhook firmado.';

export const CONNECTOR_TYPES = {
  'odoo-19': {
    id: 'odoo-19',
    label: 'Odoo 19 (JSON-2)',
    roles: ['source'],
    auth: ['api_key'],
    entities: { read: MASTER_ENTITIES, deliver: [], returns: ['huella'] },
    config: (h) => z.strictObject({ url: endpointUrl(h), service_user: z.string().min(1).max(200) }),
  },
  avocat: {
    id: 'avocat',
    label: 'Avocat',
    roles: ['target', 'provision'],
    auth: ['oauth_client_credentials'],
    entities: { read: [], deliver: ['cliente', 'proveedor'], returns: [] },
    config: (h) => z.strictObject({ url: endpointUrl(h) }),
  },
  norte: {
    id: 'norte',
    label: 'Norte',
    roles: ['target', 'provision'],
    auth: ['oauth_client_credentials'],
    entities: { read: [], deliver: ['cliente', 'proveedor', 'material', 'bom'], returns: ['huella'] },
    config: (h) => z.strictObject({ url: endpointUrl(h) }),
  },
  webhook: {
    id: 'webhook',
    label: 'Webhook firmado',
    roles: ['target'],
    auth: ['hmac'],
    entities: { read: [], deliver: MASTER_ENTITIES, returns: [] },
    config: (_allowHttp: boolean) => z.strictObject({ url: endpointUrl(false), batch_size: z.number().int().min(1).max(200).default(50) }),
  },
  sur: { id: 'sur', label: 'Sur', roles: ['provision'], auth: ['ninguna'], entities: { read: [], deliver: [], returns: [] }, note: PROVISION_ONLY, config: none },
  'wm-suite': { id: 'wm-suite', label: 'WM Suite', roles: ['provision'], auth: ['ninguna'], entities: { read: [], deliver: [], returns: [] }, note: PROVISION_ONLY, config: none },
  manglai: { id: 'manglai', label: 'Manglai', roles: ['provision'], auth: ['ninguna'], entities: { read: [], deliver: [], returns: [] }, note: PROVISION_ONLY, config: none },
} as const satisfies Record<string, ConnectorTypeMeta>;

export type ConnectorTypeId = keyof typeof CONNECTOR_TYPES;
export const CONNECTOR_TYPE_IDS = Object.keys(CONNECTOR_TYPES) as ConnectorTypeId[];
export const connectorTypeSchema = z.enum(CONNECTOR_TYPE_IDS as [ConnectorTypeId, ...ConnectorTypeId[]]);

export function typeMeta(id: ConnectorTypeId): ConnectorTypeMeta {
  return CONNECTOR_TYPES[id];
}
export const canRead = (t: ConnectorTypeId, e: Entity): boolean => (typeMeta(t).entities.read as readonly string[]).includes(e);
export const canDeliver = (t: ConnectorTypeId, e: Entity): boolean => (typeMeta(t).entities.deliver as readonly string[]).includes(e);
export const canReturn = (t: ConnectorTypeId, e: Entity): boolean => (typeMeta(t).entities.returns as readonly string[]).includes(e);
/** Un tipo de solo provisión no se puede elegir como destino de una conexión (ADR 0024). */
export const isDataTarget = (t: ConnectorTypeId): boolean => (typeMeta(t).roles as readonly string[]).includes('target');
export const isSource = (t: ConnectorTypeId): boolean => (typeMeta(t).roles as readonly string[]).includes('source');

export { ENTITIES };

/** Ficha del catálogo de un tipo: estado y a quién se le muestra. */
export const catalogEntry = (t: ConnectorTypeId): CatalogEntry | undefined => CATALOG.find((e) => e.type === t);
/** Lo puede usar este cliente (C9): los productos de MobilityForWork, solo MobilityForWork. */
export const usableBy = (t: ConnectorTypeId, customerId: string): boolean => {
  const e = catalogEntry(t);
  return !!e && visibleTo(e, customerId);
};
/** Se puede publicar una conexión con él: LIVE y con plugin. PLANNED y WAITING_API solo en borrador. */
export const publishable = (t: ConnectorTypeId): boolean => {
  const e = catalogEntry(t);
  return !!e && e.status === 'LIVE' && e.plugin;
};
