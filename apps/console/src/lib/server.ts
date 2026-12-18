import {
  createDb, createLineageStore, createLogger, IdpAdmin, InternalClient, loadRuntime, type Db, type LineageStore, type Logger, type Runtime,
} from '@brujula/shared';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

interface Services {
  rt: Runtime;
  db: Db;
  lineage: LineageStore;
  logger: Logger;
  auth: Auth;
  /** Administración de tenants de Identity Platform: solo para la plataforma (alta de clientes). */
  idp: IdpAdmin;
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
    holder.__brujula = {
      rt,
      db: createDb(rt),
      lineage: createLineageStore(rt),
      logger: createLogger('console'),
      auth: getAuth(getApps()[0] ?? initializeApp({ projectId: rt.project })),
      idp: new IdpAdmin(rt.project),
      orchestrator: new InternalClient(rt, 'orchestrator', url('ORCHESTRATOR_URL')),
      pipeline: new InternalClient(rt, 'pipeline', url('PIPELINE_URL')),
      connector: new InternalClient(rt, 'erp-connector', url('ERP_CONNECTOR_URL')),
    };
  }
  return holder.__brujula;
}

/** La demo solo existe en local, aunque alguien ponga la variable en prd. */
export const isDemo = (): boolean => process.env.BRUJULA_DEMO === '1' && services().rt.isLocal;
