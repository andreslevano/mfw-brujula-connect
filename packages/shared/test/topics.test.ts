import { describe, expect, it } from 'vitest';
import { orderingKeyOf } from '../src/topics.js';

describe('clave de orden de data.delivery (plan, PR 7)', () => {
  const e = { tenant_id: 'tn_a', object: 'material', object_key: 'MAT-1' };
  it('empieza por el destino: el mismo documento en dos destinos no se frena entre sí', () => {
    expect(orderingKeyOf('data.delivery', e, 'norte')).toBe('norte:tn_a:material:MAT-1');
    expect(orderingKeyOf('data.delivery', e, 'avocat')).not.toBe(orderingKeyOf('data.delivery', e, 'norte'));
  });
  it('los demás topics no cambian', () => {
    expect(orderingKeyOf('data.material', e, 'norte')).toBe('tn_a:MAT-1');
  });
});
