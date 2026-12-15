import { mkdir, rm } from 'node:fs/promises';
import { createSecretStore, dlqOf, loadRuntime, MAX_DELIVERY_ATTEMPTS, secretNames, SUBSCRIPTIONS, TOPICS } from '@brujula/shared';
import { PubSub } from '@google-cloud/pubsub';
import { FAKE, local, PROJECT, type Ports } from './config.js';
import { FakeOdoo } from './fakes/odoo.js';
import { FakeProduct } from './fakes/product.js';

/** Crea topics, DLQ y suscripciones push en el emulador, con la misma tabla que usa Terraform. */
export async function setupPubSub(ports: Ports): Promise<void> {
  const client = new PubSub({ projectId: PROJECT });
  for (const topic of TOPICS) {
    const dlq = dlqOf(topic);
    for (const name of [topic, dlq]) {
      if (!(await client.topic(name).exists())[0]) await client.createTopic(name);
    }
    const dlqSub = client.subscription(`${dlq}-sub`);
    if (!(await dlqSub.exists())[0]) await client.topic(dlq).createSubscription(`${dlq}-sub`);
    const { service, path } = SUBSCRIPTIONS[topic];
    const name = `${topic}-${service}`;
    if ((await client.subscription(name).exists())[0]) await client.subscription(name).delete();
    await client.topic(topic).createSubscription(name, {
      pushConfig: { pushEndpoint: `${local(ports[service])}${path}` },
      enableMessageOrdering: true,
      ackDeadlineSeconds: 120,
      retryPolicy: { minimumBackoff: { seconds: 1 }, maximumBackoff: { seconds: 5 } },
      deadLetterPolicy: {
        deadLetterTopic: `projects/${PROJECT}/topics/${dlq}`,
        maxDeliveryAttempts: MAX_DELIVERY_ATTEMPTS,
      },
    });
  }
  await client.close();
}

export async function writeFakeSecrets(env: NodeJS.ProcessEnv): Promise<void> {
  const secrets = createSecretStore(loadRuntime(env));
  await secrets.set(secretNames.odooMfwApiKey, FAKE.odooMfwKey);
  await secrets.set(secretNames.odooMfwWebhook, FAKE.odooMfwHmac);
  await secrets.set(secretNames.productWebhook('norte'), FAKE.norteHmac);
  await secrets.set(secretNames.oauthClient('avocat'), JSON.stringify(FAKE.avocat));
  await secrets.set(secretNames.oauthClient('norte'), JSON.stringify(FAKE.norte));
  await secrets.set(secretNames.signupInviteCode, FAKE.signupCode);
}

export async function resetLocalDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
}

export interface Fakes {
  odoo: FakeOdoo;
  avocat: FakeProduct;
  norte: FakeProduct;
  close(): Promise<void>;
}

export const SOLUTION_IDS = { avocat: 1, norte: 2, sur: 3, wm_suite: 4, manglai: 5 } as const;

export async function startFakes(ports: Ports, opts: { autoResults: boolean }): Promise<Fakes> {
  const odoo = new FakeOdoo();
  odoo.createDb('mfw', FAKE.odooMfwKey);
  odoo.load('mfw', 'brujula.solucion', Object.entries(SOLUTION_IDS).map(([code, id]) => ({ id, code })));
  odoo.setWebhook('mfw', { url: `${local(ports.ingress)}/hooks/odoo-mfw`, secret: FAKE.odooMfwHmac });
  const avocat = new FakeProduct('avocat', FAKE.avocat);
  const norte = new FakeProduct('norte', FAKE.norte);
  norte.results = { url: `${local(ports.ingress)}/hooks/product/norte`, secret: FAKE.norteHmac, delayMs: 1_500 };
  if (!opts.autoResults) norte.autoResults = false;
  await odoo.app.listen({ port: ports.odoo, host: '127.0.0.1' });
  await avocat.app.listen({ port: ports.avocat, host: '127.0.0.1' });
  await norte.app.listen({ port: ports.norte, host: '127.0.0.1' });
  return {
    odoo, avocat, norte,
    close: async () => {
      await Promise.all([odoo.app.close(), avocat.app.close(), norte.app.close()]);
    },
  };
}
