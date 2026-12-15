import { describe, expect, it } from 'vitest';
import {
  bomDependencies, canonicalize, checkRecord, checkTenant, contractedMasters, DEFAULT_MAPPINGS, ENTITIES, entityJsonSchema,
  filterByContract, isStale, isValidTaxId, normalizeUnit, setPath, versionFromWriteDate,
} from '../src/index.js';

const meta = { tenant_id: 'tn_a', version: 1, source_ref: 'x:1' };
const material = { ...meta, codigo: 'M1', nombre: 'Uva', udm: 'KG', peso_kg: 1, categoria: null };
const proveedor = { ...meta, codigo: 'P1', razon_social: 'Prov', id_fiscal: '76000123-6', pais_origen: 'CL' };
const rules = (entity: Parameters<typeof checkRecord>[0], r: Record<string, unknown>, contracted: string[] = ['norte']): string[] =>
  checkRecord(entity, r, contracted).map((f) => f.rule);

describe('reglas QAQC', () => {
  it('un registro correcto no tiene fallos', () => {
    expect(rules('material', material)).toEqual([]);
    expect(rules('proveedor', proveedor, ['sur', 'norte'])).toEqual([]);
  });
  it('Q01 tenant distinto o ausente', () => {
    expect(checkTenant('tn_a', 'tn_a')).toBeNull();
    expect(checkTenant('tn_a', 'tn_b')?.rule).toBe('Q01');
    expect(checkTenant('tn_a', undefined)?.rule).toBe('Q01');
  });
  it('Q02 identificador fiscal', () => {
    expect(rules('proveedor', { ...proveedor, id_fiscal: '76000123-1' })).toEqual(['Q02']);
    expect(rules('cliente', { ...meta, id: '1', razon_social: 'C', id_fiscal: 'B99000000', pais: 'ES', contacto_email: null })).toEqual(['Q02']);
  });
  it('Q03 país de origen solo bloquea a Sur', () => {
    const r = { ...proveedor, pais_origen: null };
    expect(checkRecord('proveedor', r, ['sur', 'norte'])).toMatchObject([{ rule: 'Q03', product: 'sur' }]);
    expect(rules('proveedor', r, ['norte'])).toEqual([]);
  });
  it('Q04 unidad fuera de catálogo', () => {
    expect(rules('material', { ...material, udm: 'Unidad(es)' })).toEqual(['Q04']);
    expect(rules('bom', { ...meta, material_padre: 'A', componentes: [{ material: 'B', cantidad: 1, udm: 'Rollo' }] })).toEqual(['Q04']);
  });
  it('Q05 peso negativo', () => expect(rules('material', { ...material, peso_kg: -2.5 })).toEqual(['Q05']));
  it.each([[-1, ['Q06']], [0, []], [100, []], [100.1, ['Q06']]])('Q06 pct_reciclado %d', (pct, expected) =>
    expect(rules('material', { ...material, envase: { pct_reciclado: pct } })).toEqual(expected));
  it('Q07 dependencias de una BOM, sin repetir', () => {
    expect(bomDependencies({ componentes: [{ material: 'A' }, { material: 'B' }, { material: 'A' }] })).toEqual(['A', 'B']);
  });
  it('Q08 versiones', () => {
    const last = { version: 5, sha: 'x' };
    expect(isStale({ version: 1, sha: 'x' }, null)).toBe(false);
    expect(isStale({ version: 4, sha: 'y' }, last)).toBe(true);
    expect(isStale({ version: 5, sha: 'x' }, last)).toBe(true);
    expect(isStale({ version: 6, sha: 'x' }, last)).toBe(false);
    // write_date tiene resolución de segundos: mismo segundo y contenido distinto es un cambio real.
    expect(isStale({ version: 5, sha: 'y' }, last)).toBe(false);
  });
  it('Q09 tipos, campos que faltan y campos de más', () => {
    expect(rules('material', { ...material, peso_kg: '1' })).toEqual(['Q09']);
    expect(rules('material', { ...material, nombre: undefined })).toEqual(['Q09']);
    expect(rules('material', { ...material, sorpresa: 1 })).toEqual(['Q09']);
    expect(rules('material', { ...material, nombre: 'x'.repeat(501) })).toEqual(['Q09']);
  });
});

describe('identificadores fiscales', () => {
  it.each([
    ['ES', 'B99000127', true], ['ES', 'B-99000127', true], ['ES', 'ESB99000127', true], ['ES', 'B99000128', false],
    ['ES', '12345678Z', true], ['ES', '12345678A', false], ['ES', 'X1234567L', true],
    ['CL', '76.000.123-6', true], ['CL', '77000456-K', true], ['CL', '77000456-1', false],
    ['PE', '20600012348', true], ['PE', '20600012345', false],
    ['CO', '900.000.789-7', true], ['CO', '900.000.789-2', false],
    ['MX', 'ABC010203AB1', true], ['MX', 'ABC011303AB1', false],
    ['FR', 'cualquiera', true], ['ES', '  ', false],
  ])('%s %s → %s', (country, id, ok) => expect(isValidTaxId(country, id)).toBe(ok));
});

describe('contratos de datos', () => {
  const full = { ...proveedor, geolocalizacion: '{"lat":1}' };
  it('cada producto recibe solo sus campos', () => {
    expect(filterByContract('avocat', 'proveedor', full)).toEqual({ razon_social: 'Prov', id_fiscal: '76000123-6', pais_origen: 'CL' });
    expect(filterByContract('norte', 'proveedor', full)).toEqual({ razon_social: 'Prov', pais_origen: 'CL' });
    expect(filterByContract('norte', 'cliente', { razon_social: 'C', id_fiscal: 'x', pais: 'ES', contacto_email: 'a@b.example' })).toEqual({ razon_social: 'C', pais: 'ES' });
  });
  it('lo que no está en el contrato no sale', () => {
    expect(filterByContract('avocat', 'material', material)).toBeNull();
    for (const p of ['sur', 'wm_suite', 'manglai', 'otro']) expect(filterByContract(p, 'material', material)).toBeNull();
    expect(contractedMasters(['avocat'])).toEqual(['proveedor']);
    expect(contractedMasters(['norte'])).toEqual(['proveedor', 'material', 'bom']);
    expect(contractedMasters(['manglai'])).toEqual([]);
  });
});

describe('canonización desde Odoo', () => {
  it('traduce vacíos, many2one, unidades y países', () => {
    const raw = { default_code: ' M1 ', name: 'Uva', uom_id: [3, 'Kilogramos'], weight: 2, categ_id: false };
    expect(canonicalize(raw, DEFAULT_MAPPINGS.material, meta)).toEqual({ ...meta, codigo: 'M1', nombre: 'Uva', udm: 'KG', peso_kg: 2, categoria: null });
    expect(canonicalize({ ref: 'P', name: 'N', vat: 'V', country_code: 'cl' }, DEFAULT_MAPPINGS.proveedor, meta)).toMatchObject({ pais_origen: 'CL' });
  });
  it('un obligatorio vacío queda ausente y lo detecta Q09', () => {
    const r = canonicalize({ default_code: 'M1', name: false, uom_id: [1, 'kg'], weight: 1 }, DEFAULT_MAPPINGS.material, meta);
    expect(rules('material', r)).toEqual(['Q09']);
  });
  it('no adivina unidades desconocidas', () => {
    expect(normalizeUnit('Unidad(es)')).toBe('Unidad(es)');
    expect(normalizeUnit('kg')).toBe('KG');
  });
  it('versión desde write_date en UTC', () => expect(versionFromWriteDate('2026-12-13 10:24:08')).toBe(Date.UTC(2026, 11, 13, 10, 24, 8) / 1000));
  it('una ruta no puede tocar el prototipo', () => {
    setPath({}, '__proto__.polluted', true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

it('todas las entidades se exportan como JSON Schema', () => {
  for (const e of ENTITIES) expect(entityJsonSchema(e)).toMatchObject({ type: 'object' });
});
