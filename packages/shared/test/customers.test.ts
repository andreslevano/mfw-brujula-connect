import { describe, expect, it } from 'vitest';
import { buildEnvelope, CustomerRegistry, envelopeSchema, MFW_CUSTOMER_ID, ofCustomer, withCustomers, type Db, type LineageRow } from '../src/index.js';
import { MemoryLineageStore } from '../src/testing.js';

const OTHER = 'cus_test-only-otro';

/** Registro sobre un Firestore de mentira: solo hace falta leer clientes finales. */
function registry(owners: Record<string, string>, reads = { n: 0 }): CustomerRegistry {
  const db = {
    tenant: (id: string) => ({ get: async () => (reads.n++, { data: () => (owners[id] ? { customer_id: owners[id] } : undefined) }) }),
  } as unknown as Db;
  return new CustomerRegistry(db, 50);
}

describe('customer_id en el sobre', () => {
  const base = { event_type: 'data.material.changed', tenant_id: 'tn_a', object: 'material', object_key: 'K', version: 1, origin: 'erp' as const, payload: {} };

  it('un sobre antiguo, sin customer_id, se lee como de MobilityForWork', () => {
    const { customer_id: _, ...legacy } = buildEnvelope({ ...base, customer_id: MFW_CUSTOMER_ID });
    expect(envelopeSchema.parse(legacy).customer_id).toBe(MFW_CUSTOMER_ID);
  });
  it('un customer_id mal formado no pasa', () => {
    expect(() => buildEnvelope({ ...base, customer_id: 'mobilityforwork' })).toThrow();
    expect(() => buildEnvelope({ ...base, customer_id: 'cus_' })).toThrow();
    expect(buildEnvelope({ ...base, customer_id: OTHER }).customer_id).toBe(OTHER);
  });
});

describe('registro cliente final → cliente', () => {
  it('comprueba la pareja: ok, nuevo o ajeno', async () => {
    const r = registry({ tn_a: MFW_CUSTOMER_ID, tn_b: OTHER });
    expect(await r.check({ customer_id: MFW_CUSTOMER_ID, tenant_id: 'tn_a' })).toBe('ok');
    expect(await r.check({ customer_id: OTHER, tenant_id: 'tn_a' })).toBe('ajeno');
    expect(await r.check({ customer_id: MFW_CUSTOMER_ID, tenant_id: 'tn_b' })).toBe('ajeno');
    expect(await r.check({ customer_id: 'no-es-un-cliente', tenant_id: 'tn_a' })).toBe('ajeno');
    expect(await r.check({ customer_id: MFW_CUSTOMER_ID, tenant_id: 'tn_nuevo' })).toBe('nuevo');
    expect(await r.customerOf('no es un tenant')).toBeNull();
  });
  it('guarda lo que encuentra; lo que no, solo unos instantes', async () => {
    const owners: Record<string, string> = { tn_a: MFW_CUSTOMER_ID };
    const reads = { n: 0 };
    const r = registry(owners, reads);
    await r.customerOf('tn_a');
    await r.customerOf('tn_a');
    expect(reads.n).toBe(1);
    expect(await r.customerOf('tn_luego')).toBeNull();
    owners.tn_luego = OTHER;
    expect(await r.customerOf('tn_luego')).toBeNull();
    await new Promise((ok) => setTimeout(ok, 60));
    expect(await r.customerOf('tn_luego')).toBe(OTHER);
  });
});

describe('lineage por cliente', () => {
  const row = { component: 'pipeline' as const, action: 'entrega', result: 'entregado', trace_id: 't', tenant_id: 'tn_b' };

  it('rellena customer_id desde el cliente final y rechaza una fila que lo contradice', async () => {
    const inner = new MemoryLineageStore();
    const store = withCustomers(inner, registry({ tn_a: MFW_CUSTOMER_ID, tn_b: OTHER }));
    await store.record([row, { ...row, tenant_id: null }]);
    expect(inner.rows.map((r) => r.customer_id)).toEqual([OTHER, null]);
    await expect(store.record([{ ...row, customer_id: MFW_CUSTOMER_ID }])).rejects.toThrow(/cliente final es de/);
    expect(inner.rows).toHaveLength(2);
  });
  it('una fila antigua sin cliente cuenta como de MobilityForWork, y solo de él', () => {
    const r = (customer_id: string | null): LineageRow => ({ customer_id } as LineageRow);
    expect(ofCustomer(r(null), MFW_CUSTOMER_ID)).toBe(true);
    expect(ofCustomer(r(null), OTHER)).toBe(false);
    expect(ofCustomer(r(OTHER), OTHER)).toBe(true);
    expect(ofCustomer(r(OTHER), MFW_CUSTOMER_ID)).toBe(false);
  });
  it('query y stats filtran por cliente', async () => {
    const inner = new MemoryLineageStore();
    const ts = new Date().toISOString();
    await inner.record([
      { ...row, tenant_id: 'tn_a', customer_id: null, ts },
      { ...row, tenant_id: 'tn_b', customer_id: OTHER, ts },
    ]);
    expect((await inner.query({ customerId: OTHER })).map((r) => r.tenant_id)).toEqual(['tn_b']);
    expect((await inner.query({ customerId: MFW_CUSTOMER_ID })).map((r) => r.tenant_id)).toEqual(['tn_a']);
    const since = new Date(Date.now() - 60_000).toISOString();
    expect((await inner.stats(since, OTHER)).deliveries).toBe(1);
    expect((await inner.stats(since, MFW_CUSTOMER_ID)).deliveries).toBe(1);
    expect((await inner.stats(since)).deliveries).toBe(2);
  });
});
