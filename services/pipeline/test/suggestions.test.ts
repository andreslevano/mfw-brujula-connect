import { describe, expect, it } from 'vitest';
import { HeuristicMapper } from '../src/mapper.js';
import { suggestCorrection } from '../src/suggestions.js';

describe('propuestas', () => {
  const f = (rule: 'Q04' | 'Q05' | 'Q02', field: string) => ({ rule, field, message: '', product: null });
  it('propone una unidad del catálogo o reconoce que no sabe', () => {
    expect(suggestCorrection(f('Q04', 'udm'), { udm: 'Unidad(es)' })?.patch).toEqual({ field: 'udm', value: 'UNIT' });
    expect(suggestCorrection(f('Q04', 'udm'), { udm: 'Bobina' })).toMatchObject({ confidence: 0, patch: null });
  });
  it('peso con el signo cambiado', () => expect(suggestCorrection(f('Q05', 'peso_kg'), { peso_kg: -2.5 })?.patch).toEqual({ field: 'peso_kg', value: 2.5 }));
  it('un identificador fiscal no se adivina', () => expect(suggestCorrection(f('Q02', 'id_fiscal'), {})?.patch).toBeNull());
  it('el mapper solo propone candidatos permitidos', async () => {
    const fields = [{ name: 'x_recycled_pct', masked_sample: 0 }, { name: 'x_margen', masked_sample: 0.1 }];
    expect(await new HeuristicMapper().propose({ entity: 'material', fields, candidates: ['envase.pct_reciclado'] })).toEqual([
      { source: 'x_recycled_pct', canonical: 'envase.pct_reciclado', confidence: 81 },
    ]);
    expect(await new HeuristicMapper().propose({ entity: 'material', fields, candidates: [] })).toEqual([]);
  });
});
