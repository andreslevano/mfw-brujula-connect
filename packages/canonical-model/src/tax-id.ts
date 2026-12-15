/** Validación de identificadores fiscales por país (regla Q02). */
const clean = (s: string): string => s.toUpperCase().replace(/[\s.\-/]/g, '');

const NIF_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';

function spain(raw: string): boolean {
  const id = clean(raw).replace(/^ES(?=[A-Z0-9]{9}$)/, '');
  const person = /^([XYZ]?)(\d{7,8})([A-Z])$/.exec(id);
  if (person && id.length === 9) {
    const prefix = { '': '', X: '0', Y: '1', Z: '2' }[person[1] as '' | 'X' | 'Y' | 'Z'];
    return NIF_LETTERS[Number(`${prefix}${person[2]}`) % 23] === person[3];
  }
  const company = /^([ABCDEFGHJNPQRSUVW])(\d{7})([0-9A-J])$/.exec(id);
  if (!company) return false;
  const digits = company[2] as string;
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    const n = Number(digits[i]);
    if (i % 2 === 0) sum += Math.floor((n * 2) / 10) + ((n * 2) % 10);
    else sum += n;
  }
  const control = (10 - (sum % 10)) % 10;
  const type = company[1] as string;
  const asDigit = company[3] === String(control);
  const asLetter = company[3] === 'JABCDEFGHI'[control];
  if ('PQRSNW'.includes(type)) return asLetter;
  if ('ABEH'.includes(type)) return asDigit;
  return asDigit || asLetter;
}

function chile(raw: string): boolean {
  const m = /^(\d{7,8})([0-9K])$/.exec(clean(raw).replace(/^CL/, ''));
  if (!m) return false;
  let sum = 0;
  let factor = 2;
  for (const d of [...(m[1] as string)].reverse()) {
    sum += Number(d) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const r = 11 - (sum % 11);
  return m[2] === (r === 11 ? '0' : r === 10 ? 'K' : String(r));
}

const weighted = (digits: string, weights: number[]): number =>
  weights.reduce((acc, w, i) => acc + w * Number(digits[i]), 0);

function peru(raw: string): boolean {
  const id = clean(raw).replace(/^PE/, '');
  if (!/^(10|15|16|17|20)\d{9}$/.test(id)) return false;
  const r = 11 - (weighted(id, [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]) % 11);
  return Number(id[10]) === r % 10;
}

function colombia(raw: string): boolean {
  const m = /^(\d{8,10})(\d)$/.exec(clean(raw).replace(/^CO/, ''));
  if (!m) return false;
  const weights = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43];
  const sum = [...(m[1] as string)].reverse().reduce((acc, d, i) => acc + Number(d) * (weights[i] as number), 0);
  const r = sum % 11;
  return Number(m[2]) === (r > 1 ? 11 - r : r);
}

function mexico(raw: string): boolean {
  const m = /^([A-ZÑ&]{3,4})(\d{2})(\d{2})(\d{2})([A-Z0-9]{2})([0-9A])$/.exec(clean(raw).replace(/^MX(?=.{12,13}$)/, ''));
  if (!m) return false;
  const month = Number(m[3]);
  const day = Number(m[4]);
  return month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

const VALIDATORS: Record<string, (raw: string) => boolean> = {
  ES: spain,
  CL: chile,
  PE: peru,
  CO: colombia,
  MX: mexico,
};

/**
 * Los países sin validador solo exigen un valor no vacío.
 * TODO(brujula): confirmar con MFW si hay clientes en otros países y qué formato exigirles.
 */
export function isValidTaxId(country: string | null, raw: string): boolean {
  if (!raw.trim()) return false;
  const validate = country ? VALIDATORS[country] : undefined;
  return validate ? validate(raw) : raw.trim().length >= 4;
}
