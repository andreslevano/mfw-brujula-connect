import { describe, expect, it } from 'vitest';
import { HeuristicMapper, type FieldMapper } from '../src/mapper.js';
import { connectionFields, MappingService } from '../src/mappings.js';

const service = (mapper: FieldMapper = new HeuristicMapper()): MappingService => new MappingService({} as never, mapper, {} as never);

describe('mapping de una conexión (plan, PR 10)', () => {
  it('el estándar más lo aprobado que acepta el destino; lo propuesto o rechazado no cuenta', () => {
    const fields = connectionFields('material', 'norte', [
      { source: 'x_packaging_material', canonical: 'envase.material', status: 'aprobado', confidence: 88, decided_by: 'test-only@x.example' },
      { source: 'x_recycled_pct', canonical: 'envase.pct_reciclado', status: 'propuesto', confidence: 81, decided_by: null },
      { source: 'x_otro', canonical: 'envase.peso_g', status: 'rechazado', confidence: 84, decided_by: 'test-only@x.example' },
    ]);
    expect(fields.map((f) => f.canonical)).toEqual(['codigo', 'nombre', 'udm', 'peso_kg', 'categoria', 'envase.material']);
    expect(fields.every((f) => f.status === 'aprobado')).toBe(true);
    // Avocat no acepta envase: lo aprobado no pasa su contrato.
    expect(connectionFields('material', 'avocat', [
      { source: 'x_packaging_material', canonical: 'envase.material', status: 'aprobado', confidence: 88, decided_by: null },
    ]).some((f) => f.canonical === 'envase.material')).toBe(false);
  });

  it('a la IA solo llegan campos x_ propios y enmascarados, y vuelve una propuesta por campo canónico', async () => {
    let seen: unknown;
    const mapper: FieldMapper = {
      async propose(input) {
        seen = input;
        return [
          { source: 'x_packaging_material', canonical: 'envase.material', confidence: 70 },
          { source: 'x_pack_mat', canonical: 'envase.material', confidence: 95 },
          { source: 'x_inventado', canonical: 'envase.material', confidence: 99 },
          { source: 'x_pack_mat', canonical: 'codigo', confidence: 99 },
        ];
      },
    };
    const out = await service(mapper).proposeFor('material', { x_packaging_material: 'PET', x_pack_mat: 'Vidrio', x_brujula_estado: 'ok' }, ['norte'], []);
    expect(JSON.stringify(seen)).not.toMatch(/PET|Vidrio|x_brujula_/);
    expect(out).toEqual([{ source: 'x_pack_mat', canonical: 'envase.material', confidence: 95, status: 'aprobado' }]);
  });

  it('lo ya cogido no se vuelve a proponer, y sin destinos que lo acepten no se llama a la IA', async () => {
    let calls = 0;
    const mapper: FieldMapper = { async propose() { calls++; return []; } };
    expect(await service(mapper).proposeFor('material', { x_a: 'x' }, ['avocat'], [])).toEqual([]);
    expect(await service(mapper).proposeFor('material', { x_a: 'x' }, ['norte'], ['envase.material', 'envase.peso_g', 'envase.pct_reciclado'])).toEqual([]);
    expect(calls).toBe(0);
  });
});
