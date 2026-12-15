import { ENTITY_SCHEMAS, type Entity } from './entities.js';
import { isValidTaxId } from './tax-id.js';
import { isUnit } from './units.js';

export const RULES = {
  Q01: { title: 'El tenant coincide con la credencial de origen', cause: 'Tenant no coincide' },
  Q02: { title: 'Identificador fiscal con formato válido', cause: 'Formato inválido' },
  Q03: { title: 'País de origen obligatorio para Sur', cause: 'Campo obligatorio vacío' },
  Q04: { title: 'Unidad de medida del catálogo', cause: 'Unidad de medida no mapeada' },
  Q05: { title: 'Peso no negativo', cause: 'Valor fuera de rango' },
  Q06: { title: 'Porcentaje reciclado entre 0 y 100', cause: 'Valor fuera de rango' },
  Q07: { title: 'Los componentes existen como material', cause: 'Dependencia pendiente' },
  Q08: { title: 'Versión posterior a la última procesada', cause: 'Evento antiguo' },
  Q09: { title: 'Tipos y tamaño según el esquema', cause: 'Esquema no válido' },
  /** No es una regla QAQC: el producto rechazó un registro que Brújula dio por válido. */
  ENTREGA: { title: 'El producto aceptó el registro', cause: 'Rechazado por el producto' },
} as const;
export type RuleId = keyof typeof RULES;

export interface Finding {
  rule: RuleId;
  message: string;
  field: string | null;
  /** Si está, el fallo solo bloquea la entrega a ese producto. */
  product: 'sur' | null;
}

const finding = (rule: RuleId, message: string, field: string | null, product: 'sur' | null = null): Finding => ({
  rule,
  message,
  field,
  product,
});

/** Q01: el tenant del sobre es el de la credencial con la que se obtuvo el dato. */
export function checkTenant(envelopeTenant: string, credentialTenant: unknown): Finding | null {
  return credentialTenant === envelopeTenant
    ? null
    : finding('Q01', 'El tenant del evento no coincide con el de la credencial de origen', 'tenant_id');
}

/** Q08: `version` mayor que la última procesada. Ver ADR 0015 para el empate en el mismo segundo. */
export function isStale(
  incoming: { version: number; sha: string },
  last: { version: number; sha: string } | null,
): boolean {
  if (!last) return false;
  return incoming.version < last.version || (incoming.version === last.version && incoming.sha === last.sha);
}

/** Reglas que dependen solo del registro: Q02–Q06 y Q09. Devuelve todos los fallos, no solo el primero. */
export function checkRecord(
  entity: Entity,
  record: Record<string, unknown>,
  contracted: readonly string[],
): Finding[] {
  const parsed = ENTITY_SCHEMAS[entity].safeParse(record);
  if (!parsed.success) {
    return parsed.error.issues.slice(0, 5).map((i) => {
      const field = i.path.join('.') || null;
      return finding('Q09', `${field ?? 'registro'}: ${i.message}`, field);
    });
  }
  const out: Finding[] = [];
  const r = parsed.data as Record<string, unknown>;

  if (entity === 'cliente' || entity === 'proveedor') {
    const country = (entity === 'cliente' ? r.pais : r.pais_origen) as string | null;
    if (!isValidTaxId(country, String(r.id_fiscal))) {
      out.push(finding('Q02', `id_fiscal no es válido para ${country ?? 'el país indicado'}`, 'id_fiscal'));
    }
  }
  if (entity === 'proveedor' && !r.pais_origen && contracted.includes('sur')) {
    out.push(finding('Q03', 'pais_origen vacío: es obligatorio para Sur', 'pais_origen', 'sur'));
  }
  if (entity === 'material') {
    const udm = String(r.udm);
    if (!isUnit(udm)) out.push(finding('Q04', `"${udm}" no existe en el catálogo de unidades`, 'udm'));
    if ((r.peso_kg as number) < 0) out.push(finding('Q05', `peso_kg = ${String(r.peso_kg)}`, 'peso_kg'));
    const pct = (r.envase as { pct_reciclado?: number | null } | null | undefined)?.pct_reciclado;
    if (pct !== null && pct !== undefined && (pct < 0 || pct > 100)) {
      out.push(finding('Q06', `envase.pct_reciclado = ${pct}`, 'envase.pct_reciclado'));
    }
  }
  if (entity === 'bom') {
    const bad = (r.componentes as { udm: string }[]).find((c) => !isUnit(c.udm));
    if (bad) out.push(finding('Q04', `"${bad.udm}" no existe en el catálogo de unidades`, 'componentes.udm'));
  }
  return out;
}

/** Q07: componentes de una BOM que hay que comprobar como Material del mismo tenant. */
export function bomDependencies(record: Record<string, unknown>): string[] {
  const list = record.componentes as { material: string }[] | undefined;
  return [...new Set((list ?? []).map((c) => c.material))];
}
