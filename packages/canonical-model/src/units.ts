/** Catálogo cerrado de unidades canónicas (sección 9). */
export const UNITS = ['KG', 'G', 'T', 'L', 'ML', 'M3', 'M', 'CM', 'M2', 'UNIT', 'DOZEN', 'BOX', 'PALLET', 'H'] as const;
export type Unit = (typeof UNITS)[number];

const ALIASES: Record<string, Unit> = {
  kg: 'KG', kilogramo: 'KG', kilogramos: 'KG',
  g: 'G', gr: 'G', gramo: 'G', gramos: 'G',
  t: 'T', tonelada: 'T', toneladas: 'T',
  l: 'L', litro: 'L', litros: 'L',
  ml: 'ML', mililitro: 'ML', mililitros: 'ML',
  m3: 'M3', 'm³': 'M3',
  m: 'M', metro: 'M', metros: 'M',
  cm: 'CM', centimetro: 'CM', centimetros: 'CM',
  m2: 'M2', 'm²': 'M2',
  unit: 'UNIT', units: 'UNIT', unidad: 'UNIT', unidades: 'UNIT', ud: 'UNIT', uds: 'UNIT',
  dozen: 'DOZEN', dozens: 'DOZEN', docena: 'DOZEN', docenas: 'DOZEN',
  caja: 'BOX', cajas: 'BOX', box: 'BOX',
  pallet: 'PALLET', pale: 'PALLET', palet: 'PALLET',
  h: 'H', hora: 'H', horas: 'H', hour: 'H', hours: 'H',
};

/**
 * Normaliza una unidad del ERP. Lo que no está en el catálogo vuelve tal cual para que Q04 lo detecte:
 * por ejemplo "Unidad(es)" no se adivina, va a cuarentena con una propuesta.
 */
export function normalizeUnit(raw: string): string {
  const key = raw.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return ALIASES[key] ?? raw.trim();
}

export function isUnit(value: string): value is Unit {
  return (UNITS as readonly string[]).includes(value);
}
