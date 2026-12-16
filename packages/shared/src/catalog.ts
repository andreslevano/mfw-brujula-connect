/**
 * Catálogo de sistemas (ADR 0030). Una sola tabla para la consola y la web pública: ninguna pantalla tiene su propia
 * lista. El PR 6 del plan le añade plugins y versiones; los estados y la regla de LIVE ya valen hoy.
 *
 * - LIVE: se puede publicar una conexión con él. Solo si su plugin existe (`plugin: true`); un test lo comprueba.
 * - WAITING_API: se provisiona, pero sin intercambio de datos hasta que el fabricante tenga API (ADR 0024).
 * - PLANNED: previsto, sin plugin.
 *
 * Los nombres de terceros son marcas de sus dueños: se muestran como texto, sin logotipos.
 */
export const CATALOG_STATUSES = ['LIVE', 'WAITING_API', 'PLANNED'] as const;
export type CatalogStatus = (typeof CATALOG_STATUSES)[number];
export type CatalogRole = 'origen' | 'destino';

export interface CatalogEntry {
  type: string;
  name: string;
  roles: readonly CatalogRole[];
  status: CatalogStatus;
  /** El plugin existe y está desplegado. */
  plugin: boolean;
}

export const CATALOG: readonly CatalogEntry[] = [
  // Orígenes
  { type: 'odoo-19', name: 'Odoo 19', roles: ['origen'], status: 'LIVE', plugin: true },
  { type: 'odoo-16-18', name: 'Odoo 16–18', roles: ['origen'], status: 'PLANNED', plugin: false },
  { type: 'sap-s4hana', name: 'SAP S/4HANA', roles: ['origen', 'destino'], status: 'PLANNED', plugin: false },
  { type: 'sap-ecc', name: 'SAP ECC', roles: ['origen'], status: 'PLANNED', plugin: false },
  { type: 'oracle-netsuite', name: 'Oracle NetSuite', roles: ['origen', 'destino'], status: 'PLANNED', plugin: false },
  { type: 'oracle-fusion', name: 'Oracle Fusion Cloud ERP', roles: ['origen'], status: 'PLANNED', plugin: false },
  { type: 'dynamics-bc', name: 'Dynamics 365 Business Central', roles: ['origen'], status: 'PLANNED', plugin: false },
  { type: 'dynamics-fo', name: 'Dynamics 365 Finance & Operations', roles: ['origen'], status: 'PLANNED', plugin: false },
  { type: 'sage', name: 'Sage', roles: ['origen'], status: 'PLANNED', plugin: false },
  { type: 'infor', name: 'Infor', roles: ['origen'], status: 'PLANNED', plugin: false },
  { type: 'rest-csv-origen', name: 'REST / CSV por SFTP', roles: ['origen'], status: 'PLANNED', plugin: false },
  // Destinos
  { type: 'avocat', name: 'Avocat', roles: ['destino'], status: 'LIVE', plugin: true },
  { type: 'norte', name: 'Norte', roles: ['destino'], status: 'LIVE', plugin: true },
  // ADR 0030 lo da como LIVE en la v1, pero su plugin llega con el PR 6: hasta entonces no se anuncia como disponible.
  { type: 'webhook', name: 'REST / webhook firmado', roles: ['destino'], status: 'PLANNED', plugin: false },
  { type: 'sur', name: 'Sur', roles: ['destino'], status: 'WAITING_API', plugin: false },
  { type: 'manglai', name: 'Manglai', roles: ['destino'], status: 'WAITING_API', plugin: false },
  { type: 'wm-suite', name: 'WM Suite', roles: ['destino'], status: 'WAITING_API', plugin: false },
  { type: 'salesforce', name: 'Salesforce', roles: ['destino'], status: 'PLANNED', plugin: false },
  { type: 'hubspot', name: 'HubSpot', roles: ['destino'], status: 'PLANNED', plugin: false },
  { type: 'dynamics-365', name: 'Dynamics 365', roles: ['destino'], status: 'PLANNED', plugin: false },
  { type: 'shopify', name: 'Shopify', roles: ['destino'], status: 'PLANNED', plugin: false },
  { type: 'sap-ariba', name: 'SAP Ariba', roles: ['destino'], status: 'PLANNED', plugin: false },
  { type: 'snowflake', name: 'Snowflake', roles: ['destino'], status: 'PLANNED', plugin: false },
  { type: 'bigquery', name: 'BigQuery', roles: ['destino'], status: 'PLANNED', plugin: false },
  { type: 'osapiens', name: 'osapiens', roles: ['destino'], status: 'PLANNED', plugin: false },
];

/** Disponible para publicar: LIVE y con plugin. Es lo único que la web puede anunciar como disponible. */
export const isAvailable = (e: CatalogEntry): boolean => e.status === 'LIVE' && e.plugin;
