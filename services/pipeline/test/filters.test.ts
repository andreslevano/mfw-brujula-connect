import { describe, expect, it } from 'vitest';
import { matchesFilters } from '../src/pipeline.js';

const r = { nombre: 'Palta', peso_kg: 2, envase: { material: 'vidrio' }, categoria: null };

describe('filtros de una conexión (todos con Y)', () => {
  it.each([
    [{ field: 'nombre', op: 'eq', value: 'Palta' }, true],
    [{ field: 'nombre', op: 'ne', value: 'Palta' }, false],
    [{ field: 'envase.material', op: 'in', value: ['vidrio', 'papel'] }, true],
    [{ field: 'envase.material', op: 'not_in', value: ['vidrio'] }, false],
    [{ field: 'peso_kg', op: 'gt', value: 1 }, true],
    [{ field: 'peso_kg', op: 'lt', value: 1 }, false],
    [{ field: 'categoria', op: 'exists' }, false],
    [{ field: 'no_existe', op: 'gt', value: 0 }, false],
  ] as const)('%o → %s', (f, ok) => {
    expect(matchesFilters(r, [f as never])).toBe(ok);
  });
  it('sin filtros, pasa todo; con varios, tienen que cumplirse todos', () => {
    expect(matchesFilters(r, [])).toBe(true);
    expect(matchesFilters(r, [{ field: 'nombre', op: 'eq', value: 'Palta' }, { field: 'peso_kg', op: 'lt', value: 1 }] as never)).toBe(false);
  });
});
