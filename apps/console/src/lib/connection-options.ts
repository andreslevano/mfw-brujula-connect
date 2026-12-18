import { canDeliver, publishable, type ConnectorTypeId, type System } from '@brujula/config';
import { contractFields, entityFields, MASTER_ENTITIES, type MasterEntity } from '@brujula/canonical-model';
import { CATALOG } from '@brujula/shared/catalog';

/**
 * Qué se puede elegir en el editor de una conexión (plan, PR 10). El servidor vuelve a validarlo todo al validar y
 * publicar; esto solo evita ofrecer lo que no se podría publicar.
 */
export interface DestinationOption {
  system_id: string;
  /** Estable entre versiones: el producto en los de MFW, para conservar las claves de lo ya entregado. */
  target_id: string;
  name: string;
  type: string;
  /** Objeto → campos canónicos que el destino acepta. */
  objects: Partial<Record<MasterEntity, string[]>>;
}

export const ENTITY_LABEL: Record<MasterEntity, string> = { material: 'Materiales', proveedor: 'Proveedores', bom: 'Listas de materiales', almacen: 'Almacenes' };

export function destinationOptions(systems: (System & { id: string })[]): DestinationOption[] {
  const named = new Map<string, number>();
  for (const s of systems) named.set(s.name, (named.get(s.name) ?? 0) + 1);
  // Dos sistemas con el mismo nombre se distinguen por su tipo y el final de su identificador.
  const label = (s: System & { id: string }): string =>
    (named.get(s.name) ?? 0) > 1 ? `${s.name} (${CATALOG.find((e) => e.type === s.type)?.name ?? s.type} · ${s.id.slice(-4)})` : s.name;
  return systems
    .filter((s) => s.status === 'activo' && publishable(s.type as ConnectorTypeId))
    .flatMap((s) => {
      const product = CATALOG.find((e) => e.type === s.type)?.product ?? null;
      const objects: DestinationOption['objects'] = {};
      for (const e of MASTER_ENTITIES) {
        if (!canDeliver(s.type as ConnectorTypeId, e)) continue;
        // Lo que de verdad sale hacia un producto es la intersección con su contrato: solo se ofrece eso.
        const fields = product ? contractFields(product, e) : entityFields(e);
        if (fields?.length) objects[e] = [...fields];
      }
      if (!Object.keys(objects).length) return [];
      return [{ system_id: s.id, target_id: product ?? `t-${s.id.slice(4)}`, name: label(s), type: s.type, objects }];
    });
}
