import {
  createAccessEventStore, createDb, createLineageStore, createLogger, createTxtResolver, firebaseTenantAccounts, IdpAdmin, InternalClient, loadRuntime,
  type AccessEventStore, type Db, type LineageStore, type Logger, type Runtime, type TenantAccounts, type TxtResolver,
} from '@brujula/shared';
import { createConfigAuditStore, type ConfigAuditStore } from '@brujula/config';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

interface Services {
  rt: Runtime;
  db: Db;
  lineage: LineageStore;
  /** `audit.access_events`: cada vista de plataforma deja su evento. */
  access: AccessEventStore;
  /** `audit.config_changes`: la escribe el orquestador; la consola solo la lee. */
  configAudit: ConfigAuditStore;
  logger: Logger;
  auth: Auth;
  /** Administración de tenants de Identity Platform: solo para la plataforma (alta de clientes). */
  idp: IdpAdmin;
  /** Cuentas dentro del tenant de cada cliente, para la entrada por dominio. */
  accounts: TenantAccounts;
  /** Registros TXT para verificar dominios. En local, `local_dns` de Firestore. */
  txt: TxtResolver;
  orchestrator: InternalClient;
  pipeline: InternalClient;
  connector: InternalClient;
}

const holder = globalThis as typeof globalThis & { __brujula?: Services };

/** Dependencias del servidor. Se crean con la primera petición para que el build no necesite entorno. */
export function services(): Services {
  if (!holder.__brujula) {
    const rt = loadRuntime();
    const url = (name: string): string => {
      const v = process.env[name];
      if (!v) throw new Error(`Falta la variable ${name}`);
      return v;
    };
    const db = createDb(rt);
    const auth = getAuth(getApps()[0] ?? initializeApp({ projectId: rt.project }));
    holder.__brujula = {
      rt,
      db,
      lineage: createLineageStore(rt),
      access: createAccessEventStore(rt),
      configAudit: createConfigAuditStore(rt),
      logger: createLogger('console'),
      auth,
      idp: new IdpAdmin(rt.project),
      accounts: firebaseTenantAccounts(auth),
      txt: createTxtResolver(rt.isLocal, db),
      orchestrator: new InternalClient(rt, 'orchestrator', url('ORCHESTRATOR_URL')),
      pipeline: new InternalClient(rt, 'pipeline', url('PIPELINE_URL')),
      connector: new InternalClient(rt, 'erp-connector', url('ERP_CONNECTOR_URL')),
    };
  }
  return holder.__brujula;
}

/** La demo solo existe en local, aunque alguien ponga la variable en prd. */
export const isDemo = (): boolean => process.env.BRUJULA_DEMO === '1' && services().rt.isLocal;
