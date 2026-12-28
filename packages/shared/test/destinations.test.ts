import { describe, expect, it } from 'vitest';
import { MemoryLineageStore, MFW_CUSTOMER_ID, type LineageInput } from '../src/index.js';

const row = (over: Partial<LineageInput>): LineageInput => ({
  trace_id: 'test-only-trace', component: 'pipeline', action: 'entrega', result: 'entregado', target_system: 'norte',
  tenant_id: 'tn_test-only-a', customer_id: 'cus_test-only-a', ...over,
});

describe('estado por destino', () => {
  it('cuenta por cliente final y destino, con la última entrega y el último error', async () => {
    const l = new MemoryLineageStore();
    await l.record([
      row({}), row({ result: 'duplicado' }), row({ result: 'rechazado' }), row({ result: 'error' }), row({ result: 'aparcado' }),
      row({ result: 'sin_cambios' }), row({ target_system: 'avocat' }), row({ action: 'enrutado' }),
      row({ customer_id: 'cus_test-only-b', tenant_id: 'tn_test-only-b' }),
    ]);
    const out = await l.destinations('2000-01-01T00:00:00.000Z', 'cus_test-only-a');
    expect(out.map((d) => d.target).sort()).toEqual(['avocat', 'norte']);
    const norte = out.find((d) => d.target === 'norte');
    expect(norte).toMatchObject({ tenant_id: 'tn_test-only-a', delivered: 2, rejected: 1, errors: 1, parked: 1 });
    expect(norte?.last_delivered).toEqual(expect.any(String));
    expect(norte?.last_error).toEqual(expect.any(String));
  });

  it('respeta la ventana y no mezcla clientes; las filas sin cliente son del primer cliente', async () => {
    const l = new MemoryLineageStore();
    await l.record([row({ customer_id: null })]);
    expect(await l.destinations('2000-01-01T00:00:00.000Z', 'cus_test-only-a')).toEqual([]);
    expect(await l.destinations('2000-01-01T00:00:00.000Z', MFW_CUSTOMER_ID)).toHaveLength(1);
    expect(await l.destinations('2999-01-01T00:00:00.000Z', MFW_CUSTOMER_ID)).toEqual([]);
  });
});
