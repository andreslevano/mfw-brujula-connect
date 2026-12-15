import { resolve } from 'node:path';

/** Puertos y entorno de la plataforma local. Nada de esto vale fuera del proyecto ficticio `demo-brujula`. */
export const PROJECT = 'demo-brujula';

export interface Ports {
  ingress: number;
  orchestrator: number;
  pipeline: number;
  'erp-connector': number;
  odoo: number;
  avocat: number;
  norte: number;
  console: number;
}
export const DEV_PORTS: Ports = {
  ingress: 4100, orchestrator: 4101, pipeline: 4102, 'erp-connector': 4103, odoo: 4201, avocat: 4202, norte: 4203, console: 3000,
};
export const TEST_PORTS: Ports = {
  ingress: 5100, orchestrator: 5101, pipeline: 5102, 'erp-connector': 5103, odoo: 5201, avocat: 5202, norte: 5203, console: 5000,
};

export const local = (port: number): string => `http://127.0.0.1:${port}`;

export function localEnv(ports: Ports, localDir: string): Record<string, string> {
  return {
    BRUJULA_ENV: 'local',
    // Sin esto las librerías de Google buscan el servidor de metadatos de GCP.
    METADATA_SERVER_DETECTION: 'none',
    GOOGLE_CLOUD_PROJECT: PROJECT,
    BRUJULA_LOCAL_DIR: resolve(localDir),
    FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
    PUBSUB_EMULATOR_HOST: '127.0.0.1:8085',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
    ODOO_MFW_URL: `${local(ports.odoo)}/mfw`,
    AVOCAT_URL: local(ports.avocat),
    NORTE_URL: local(ports.norte),
    INGRESS_URL: local(ports.ingress),
    ORCHESTRATOR_URL: local(ports.orchestrator),
    PIPELINE_URL: local(ports.pipeline),
    ERP_CONNECTOR_URL: local(ports['erp-connector']),
  };
}

/** Valores falsos evidentes: solo existen en `.local/secrets` y en memoria de los servidores falsos. */
export const FAKE = {
  odooMfwKey: 'test-only-odoo-mfw-key',
  odooMfwHmac: 'test-only-odoo-mfw-hmac',
  norteHmac: 'test-only-norte-hmac',
  avocat: { client_id: 'brujula-avocat', client_secret: 'test-only-avocat-secret' },
  norte: { client_id: 'brujula-norte', client_secret: 'test-only-norte-secret' },
  erpKey: (db: string): string => `test-only-erp-key-${db}`,
  /** Código de invitación del registro web en local. En prd lo pone MFW en Secret Manager. */
  signupCode: '0000',
};
