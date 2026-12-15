import { checkRecord, type Finding } from '@brujula/canonical-model';
import type { OdooClient } from '@brujula/connectors';
import { PRODUCTS, type Product } from '@brujula/shared';
import { z } from 'zod';

const text = z.union([z.string(), z.literal(false), z.null()]).optional().transform((v) => (v ? v.trim() : ''));
const partnerSchema = z.looseObject({
  id: z.number().int(),
  name: text,
  vat: text,
  country_code: text,
  email: text,
  active: z.boolean(),
  x_brujula_cliente: z.boolean(),
  x_brujula_soluciones: z.array(z.number().int()),
  write_date: z.string(),
});
const solutionSchema = z.looseObject({ code: z.string() });

export interface Partner {
  id: number;
  name: string;
  tax_id: string;
  country: string;
  email: string;
  isClient: boolean;
  contracted: Product[];
  unknownSolutions: string[];
}

const FIELDS = ['name', 'vat', 'country_code', 'email', 'active', 'x_brujula_cliente', 'x_brujula_soluciones', 'write_date'];

/**
 * Lee el cliente completo de Odoo MFW. `null` si ya no existe.
 * TODO(brujula): confirmar con MFW si el disparador del alta es `res.partner` o una línea de `sale.subscription`.
 */
export async function readPartner(odoo: OdooClient, id: number): Promise<Partner | null> {
  const [raw] = await odoo.read('res.partner', [id], FIELDS);
  if (!raw) return null;
  const p = partnerSchema.parse(raw);
  const codes = p.x_brujula_soluciones.length
    ? (await odoo.read('brujula.solucion', p.x_brujula_soluciones, ['code'])).map((r) => solutionSchema.parse(r).code)
    : [];
  return {
    id: p.id,
    name: p.name,
    tax_id: p.vat,
    country: p.country_code.toUpperCase(),
    email: p.email.toLowerCase(),
    isClient: p.active && p.x_brujula_cliente,
    contracted: PRODUCTS.filter((x) => codes.includes(x)),
    unknownSolutions: codes.filter((c) => !(PRODUCTS as readonly string[]).includes(c)),
  };
}

/** QAQC de Cliente (Q02 y Q09). Además exige email: sin él no hay a quién invitar. */
export function validatePartner(p: Partner, tenantId: string): Finding[] {
  if (!p.email) {
    return [{ rule: 'Q09', message: 'contacto_email vacío: hace falta para invitar al administrador', field: 'contacto_email', product: null }];
  }
  return checkRecord(
    'cliente',
    {
      tenant_id: tenantId,
      version: 0,
      source_ref: `res.partner:${p.id}`,
      id: String(p.id),
      razon_social: p.name,
      id_fiscal: p.tax_id,
      pais: p.country,
      contacto_email: p.email,
    },
    p.contracted,
  );
}
