import { ConfigService, createConfigAuditStore } from '@brujula/config';
import { createProvisioningAdapters, OdooClient, PLUGINS } from '@brujula/connectors';
import {
  BrujulaError,
  createCallerVerifier,
  createDb,
  createTxtResolver,
  firebaseTenantAccounts,
  createLineageStore,
  createLogger,
  createPayloadStore,
  createSecretStore,
  CustomerRegistry,
  InternalClient,
  loadRuntime,
  OAuthTokenProvider,
  optionalUrl,
  ProcessedEvents,
  secretNames,
  withCustomers,
} from '@brujula/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { buildOrchestrator } from './app.js';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FirebaseIdentityService } from './identity.js';
import { Orchestrator } from './service.js';
import { CloudWorkflowLauncher, LocalWorkflowLauncher } from './workflows.js';

const config = z.object({
  // Vacía: la conexión con el Odoo de MFW queda desactivada hasta que se configure.
  ODOO_MFW_URL: optionalUrl,
  AVOCAT_URL: optionalUrl,
  NORTE_URL: optionalUrl,
  ERP_CONNECTOR_URL: z.url(),
  WORKFLOWS_LOCATION: z.string().default('europe-southwest1'),
});

export async function compose(env: NodeJS.ProcessEnv = process.env): Promise<FastifyInstance> {
  const rt = loadRuntime(env);
  const c = config.parse(env);
  const logger = createLogger('orchestrator');
  const db = createDb(rt);
  const customers = new CustomerRegistry(db);
  const payloads = createPayloadStore(rt);
  const secrets = createSecretStore(rt);
  const urls = { avocat: c.AVOCAT_URL, norte: c.NORTE_URL };
  const erp = new InternalClient(rt, 'erp-connector', c.ERP_CONNECTOR_URL);
  const anyObject = z.looseObject({});

  const orchestrator = new Orchestrator({
    db,
    payloads,
    lineage: withCustomers(createLineageStore(rt), customers),
    logger,
    odooMfw: async () => {
      if (!c.ODOO_MFW_URL) {
        throw new BrujulaError('odoo_mfw_disabled', 'La conexión con el Odoo de MFW está desactivada: falta ODOO_MFW_URL', { status: 503 });
      }
      const apiKey = await secrets.get(secretNames.odooMfwApiKey);
      if (!apiKey) throw new BrujulaError('missing_secret', `Falta el secreto ${secretNames.odooMfwApiKey}`);
      return new OdooClient({ url: c.ODOO_MFW_URL, apiKey, allowLocal: rt.isLocal });
    },
    adapters: createProvisioningAdapters(urls, new OAuthTokenProvider(secrets, urls)),
    identity: new FirebaseIdentityService(rt.project),
    erp: {
      disable: async (tenantId, trace_id) => {
        await erp.call(anyObject, { path: `/internal/tenants/${tenantId}/erp-connection/disable`, body: { actor: 'sistema', trace_id } });
      },
      startInitialLoad: async (tenantId) => {
        await erp.call(anyObject, { path: `/internal/tenants/${tenantId}/initial-load`, body: { actor: 'sistema' } });
      },
    },
  });
  orchestrator.useLauncher(
    rt.isLocal ? new LocalWorkflowLauncher(orchestrator) : new CloudWorkflowLauncher(rt.project, c.WORKFLOWS_LOCATION),
  );
  return buildOrchestrator({
    logger,
    verifier: createCallerVerifier(rt, env),
    processed: new ProcessedEvents(db.fs, 'orchestrator'),
    customers,
    payloads,
    orchestrator,
    config: { service: new ConfigService({ fs: db.fs, audit: createConfigAuditStore(rt), allowHttp: rt.isLocal, secrets, plugins: PLUGINS }), db },
    domains: { db, accounts: firebaseTenantAccounts(getAuth(getApps()[0] ?? initializeApp({ projectId: rt.project }))), txt: createTxtResolver(rt.isLocal, db) },
  });
}
