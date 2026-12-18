import { PubSub } from '@google-cloud/pubsub';
import { buildEnvelope, MFW_CUSTOMER_ID, newTraceId } from '@brujula/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { material } from './data.js';
import { startPlatform, stateOf, waitFor, type Platform } from './harness.js';

/** Entregas fallidas: de la DLQ a la consola, y de vuelta a su topic al reenviarlas. */
const A = 'tn_bodega-fallida';
const OTHER = 'cus_test-only-ajeno';
let p: Platform;
let client: PubSub;

const envelope = (n: number) =>
  buildEnvelope({
    event_type: 'data.material.changed',
    customer_id: MFW_CUSTOMER_ID,
    tenant_id: A,
    object: 'material',
    object_key: `MAT-${String(n).padStart(5, '0')}`,
    version: 1_000 + n,
    origin: 'erp',
    occurred_at: new Date().toISOString(),
    trace_id: newTraceId(),
    payload: {
      credential_tenant_id: A,
      load: null,
      records: [{ source_id: n, key: `MAT-${String(n).padStart(5, '0')}`, version: 1_000 + n, raw: { ...material(n, { name: `Fallido ${n}` }), write_date: '2026-12-18 10:00:00' } }],
    },
  });

/** Lo que haría Pub/Sub tras el décimo intento: dejar el mensaje, con sus atributos, en la DLQ del topic. */
async function deadLetter(e: ReturnType<typeof envelope>): Promise<void> {
  await client.topic('data.material-dlq').publishMessage({
    json: e,
    attributes: { event_id: e.event_id, customer_id: e.customer_id, tenant_id: e.tenant_id, trace_id: e.trace_id, event_type: e.event_type },
  });
}
const idOf = (e: ReturnType<typeof envelope>): string => `data.material__${e.event_id}__-`;

beforeAll(async () => {
  p = await startPlatform();
  client = new PubSub({ projectId: 'demo-brujula' });
  await p.saveClient({ id: 7, name: 'Bodega Fallida', solutions: ['norte'] });
  await waitFor('alta', async () => (await stateOf(p, A, 'norte')) === 'activo');
});
afterAll(async () => {
  await client?.close();
  await p?.stop();
});

describe('entregas fallidas', () => {
  const first = envelope(501);
  const second = envelope(502);

  it('el job recoge la DLQ: metadatos en Firestore, el mensaje en Storage, y avisa', async () => {
    await deadLetter(first);
    await deadLetter(second);
    const r = await waitFor('recogidos', async () => {
      const res = await p.call('pipeline', '/jobs/collect-failed');
      return (await p.db.failedMessages.doc(idOf(second)).get()).exists ? res : null;
    }, 60_000);
    expect(r.status).toBe(200);
    const doc = (await p.db.failedMessages.doc(idOf(first)).get()).data();
    expect(doc).toMatchObject({ topic: 'data.material', customer_id: MFW_CUSTOMER_ID, tenant_id: A, object_key: 'MAT-00501', status: 'pendiente', times: 1 });
    expect(doc?.payload_ref).toMatch(/^gs:\/\//);
    // Del dato del ERP, nada en Firestore.
    expect(JSON.stringify(doc)).not.toContain('Fallido 501');
    const { readFile } = await import('node:fs/promises');
    expect(await readFile(p.logFile, 'utf8')).toContain('"alert":"failed_messages"');
  });

  it('otro cliente no lo puede reenviar ni descartar: responde como si no existiera', async () => {
    expect((await p.call('pipeline', `/internal/failed/${idOf(first)}/replay`, { actor: 'test-only@x.example', customer_id: OTHER })).status).toBe(404);
    expect((await p.call('pipeline', `/internal/failed/${idOf(first)}/discard`, { actor: 'test-only@x.example', customer_id: OTHER })).status).toBe(404);
    expect((await p.db.failedMessages.doc(idOf(first)).get()).data()?.status).toBe('pendiente');
  });

  it('reenviar lo vuelve a publicar en su topic y llega a su destino; no se reenvía dos veces', async () => {
    const r = await p.call('pipeline', `/internal/failed/${idOf(first)}/replay`, { actor: 'test-only@x.example', customer_id: MFW_CUSTOMER_ID });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const rec = await waitFor('entrega tras reenviar', async () => p.norte.record(A, 'material', 'MAT-00501'));
    expect(rec.data).toMatchObject({ codigo: 'MAT-00501', nombre: 'Fallido 501' });
    expect((await p.db.failedMessages.doc(idOf(first)).get()).data()).toMatchObject({ status: 'reenviado', decided_by: 'test-only@x.example' });
    expect((await p.call('pipeline', `/internal/failed/${idOf(first)}/replay`, { actor: 'test-only@x.example', customer_id: MFW_CUSTOMER_ID })).status).toBe(409);
  });

  it('descartar lo cierra sin enviar nada; si vuelve a fallar, se reabre el mismo con una vez más', async () => {
    expect((await p.call('pipeline', `/internal/failed/${idOf(second)}/discard`, { actor: 'test-only@x.example', customer_id: MFW_CUSTOMER_ID })).status).toBe(200);
    expect(p.norte.record(A, 'material', 'MAT-00502')).toBeFalsy();
    await deadLetter(second);
    await waitFor('reabierto', async () => {
      await p.call('pipeline', '/jobs/collect-failed');
      return (await p.db.failedMessages.doc(idOf(second)).get()).data()?.status === 'pendiente';
    }, 60_000);
    expect((await p.db.failedMessages.doc(idOf(second)).get()).data()).toMatchObject({ times: 2, decided_by: null });
  });
});
