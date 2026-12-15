/** Registros de ejemplo con la forma que devuelve Odoo. */
export const material = (id: number, over: Record<string, unknown> = {}): { id: number } & Record<string, unknown> => ({
  id, default_code: `MAT-${String(id).padStart(5, '0')}`, name: `Material ${id}`, uom_id: [1, 'kg'], weight: 1.5, categ_id: [1, 'General'], ...over,
});
export const supplier = (id: number, over: Record<string, unknown> = {}): { id: number } & Record<string, unknown> => ({
  id, ref: `PRV-${id}`, name: `Proveedor ${id}`, vat: 'B99000127', country_code: 'ES', supplier_rank: 1, ...over,
});
