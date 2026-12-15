import { entityFields, MASTER_ENTITIES, type Entity, type MasterEntity } from './entities.js';

type ContractProduct = 'avocat' | 'norte';

/** Contratos de datos del MVP (sección 9.1). Lo que no aparece aquí no sale de Brújula. */
export const DATA_CONTRACTS: Record<ContractProduct, Partial<Record<Entity, readonly string[]>>> = {
  avocat: {
    cliente: ['razon_social', 'id_fiscal', 'pais'],
    proveedor: ['razon_social', 'id_fiscal', 'pais_origen'],
  },
  norte: {
    cliente: ['razon_social', 'pais'],
    proveedor: ['razon_social', 'pais_origen'],
    material: ['codigo', 'nombre', 'udm', 'peso_kg', 'categoria', 'envase'],
    bom: entityFields('bom'),
  },
};

/** Resultados que devuelve cada producto y campo del ERP donde se escriben. */
export const RETURN_CONTRACTS: Partial<Record<string, readonly Entity[]>> = { norte: ['huella'] };

function contractOf(product: string): Partial<Record<Entity, readonly string[]>> {
  return product === 'avocat' || product === 'norte' ? DATA_CONTRACTS[product] : {};
}

export function contractFields(product: string, entity: Entity): readonly string[] | null {
  return contractOf(product)[entity] ?? null;
}

export function isSubscribed(product: string, entity: Entity): boolean {
  return contractFields(product, entity) !== null;
}

/** Minimización: devuelve solo los campos del contrato; `null` si el producto no recibe la entidad. */
export function filterByContract(
  product: string,
  entity: Entity,
  record: Record<string, unknown>,
): Record<string, unknown> | null {
  const fields = contractFields(product, entity);
  if (!fields) return null;
  return Object.fromEntries(fields.filter((f) => record[f] !== undefined).map((f) => [f, record[f]]));
}

/** Maestros que hay que leer del ERP según lo contratado (carga inicial), en orden de dependencia. */
export function contractedMasters(products: readonly string[]): MasterEntity[] {
  return MASTER_ENTITIES.filter((e) => products.some((p) => isSubscribed(p, e)));
}
