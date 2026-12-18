import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { PubSub } from '@google-cloud/pubsub';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FAKE, local, TEST_PORTS } from '../../dev/config.js';
import { material } from './data.js';
import { startPlatform, stateOf, statusOf, waitFor, type Platform } from './harness.js';

const A = 'tn_cliente-a';
let p: Platform;
beforeAll(async () => {
  p = await startPlatform();
  await p.saveClient({ id: 1, name: 'Cliente A', email: 'persona.privada@cliente-a.example', solutions: ['norte'] });
  await waitFor('alta', async () => (await stateOf(p, A, 'norte')) === 'activo');
  p.odoo.createDb('a', FAKE.erpKey('a'));
  p.odoo.load('a', 'product.product', [material(1)]);
  await p.connectErp(A, 'a');
  await waitFor('carga', async () => (await statusOf(p, A)) === 'activo');
});
afterAll(() => p?.stop());

describe('seguridad de punta a punta', () => {
  it('un resultado de Norte para un cliente que no lo tiene contratado no se escribe', async () => {
    await p.saveClient({ id: 2, name: 'Cliente B', solutions: ['avocat'] });
    await waitFor('alta B', async () => (await stateOf(p, 'tn_cliente-b', 'avocat')) === 'activo');
    expect(await p.norte.sendFootprint('tn_cliente-b', 'MAT-1')).toBe(202);
    await waitFor('evento de seguridad', async () => (await p.lineage.query({ tenantId: 'tn_cliente-b', actions: ['evento_seguridad'] })).length === 1);
    expect((await p.db.quarantine.where('tenant_id', '==', 'tn_cliente-b').get()).docs[0]?.data().rule_id).toBe('Q01');
  });

  it('un mismo evento entregado dos veces por Pub/Sub se procesa una vez', async () => {
    const before = p.norte.batches.length;
    await p.odoo.save('a', 'product.product', material(5));
    await waitFor('entrega', async () => p.norte.record(A, 'material', 'MAT-00005'));
    await waitFor('evento cerrado', async () => {
      const row = (await p.lineage.query({ tenantId: A, actions: ['entrega'] }))[0];
      const doc = row && (await p.db.fs.collection('processed_events').doc(`pipeline__${row.event_id}`).get());
      return doc?.data()?.status === 'hecho';
    });
    expect(p.norte.batches.length).toBe(before + 1);
  });

  it('un mensaje imposible de procesar acaba en la DLQ tras agotar los intentos, no se pierde', async () => {
    // El emulador no reenvía a la DLQ si la suscripción tiene orden (Pub/Sub real sí): se prueba el mismo endpoint sin orden.
    const client = new PubSub({ projectId: 'demo-brujula' });
    const [topic] = await client.createTopic(`prueba-${Date.now()}`);
    await topic.createSubscription(`${topic.name.split('/').pop()}-push`, {
      pushConfig: { pushEndpoint: `${local(TEST_PORTS.pipeline)}/pubsub/data.material` },
      retryPolicy: { minimumBackoff: { seconds: 0, nanos: 1e8 }, maximumBackoff: { seconds: 1 } },
      deadLetterPolicy: { deadLetterTopic: 'projects/demo-brujula/topics/data.material-dlq', maxDeliveryAttempts: 5 },
    });
    const received: string[] = [];
    const sub = client.subscription('data.material-dlq-sub');
    sub.on('message', (m) => {
      received.push(m.data.toString());
      m.ack();
    });
    await topic.publishMessage({ json: { roto: true } });
    // La DLQ es compartida: se busca este mensaje, no el primero que llegue.
    await waitFor('mensaje en la DLQ', async () => received.some((r) => r === JSON.stringify({ roto: true })), 90_000);
    await sub.close();
    await client.close();
  });

  it('Firestore guarda referencias, nunca secretos', async () => {
    const key = await p.secrets.get(`erp-${A}-api-key`);
    const hmac = await p.secrets.get(`erp-${A}-webhook-hmac`);
    const dump = JSON.stringify(await dumpAll(p));
    expect(dump).toContain(`erp-${A}-api-key`);
    for (const secret of [key, hmac, FAKE.norte.client_secret]) expect(dump).not.toContain(secret);
    expect(dump).not.toMatch(/test-only/);
  });

  it('el navegador no puede leer ni escribir Firestore', async () => {
    const url = 'http://127.0.0.1:8080/v1/projects/demo-brujula/databases/(default)/documents/tenants';
    expect((await fetch(url)).status).toBe(403);
    expect((await fetch(url, { method: 'POST', body: '{"fields":{}}' })).status).toBe(403);
  });

  it('ningún secreto ni dato personal aparece en los logs ni en el lineage', async () => {
    // Fuerza también caminos de error.
    p.norte.down = true;
    await p.odoo.save('a', 'product.product', material(6));
    await fetch(`${local(TEST_PORTS.ingress)}/hooks/odoo-mfw`, { method: 'POST', body: '{"api_key":"test-only-en-el-cuerpo"}' });
    await new Promise((r) => setTimeout(r, 1_500));
    p.norte.down = false;

    const hmac = (await p.secrets.get(`erp-${A}-webhook-hmac`)) as string;
    const dir = join(process.cwd(), '.local', 'test');
    const logs = await readFile(p.logFile, 'utf8');
    const lineage = await readFile(join(dir, 'lineage.jsonl'), 'utf8');
    expect(logs.length).toBeGreaterThan(200);
    for (const text of [logs, lineage]) {
      expect(text).not.toContain(hmac);
      expect(text).not.toMatch(/test-only/);
      expect(text).not.toMatch(/bearer\s+(?!\[oculto\])[\w.-]{6,}/i);
      expect(text).not.toMatch(/-----BEGIN|AIza[\w-]{30}|ya29\.|eyJ[\w-]{10,}\.eyJ/);
      expect(text).not.toContain('persona.privada@');
    }
    // El lineage tampoco lleva el dato: solo claves y hashes.
    expect(lineage).not.toContain('Material 1');
    expect((await readdir(join(dir, 'secrets'))).length).toBeGreaterThan(0);
  });
});

async function dumpAll(platform: Platform): Promise<unknown[]> {
  const out: unknown[] = [];
  const visit = async (cols: FirebaseFirestore.CollectionReference[]): Promise<void> => {
    for (const c of cols) {
      for (const ref of await c.listDocuments()) {
        out.push((await ref.get()).data());
        await visit(await ref.listCollections());
      }
    }
  };
  await visit(await platform.db.fs.listCollections());
  return out;
}
