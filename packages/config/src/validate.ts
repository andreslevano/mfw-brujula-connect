import { entityFields, MAPPABLE_FIELDS, type Entity } from '@brujula/canonical-model';
import { canDeliver, canRead, canReturn, isDataTarget, isSource, publishable, typeMeta, usableBy } from './catalog.js';
import type { Connection, ConnectionSpec, Finding, System } from './schema.js';

/** Lo que la validación necesita saber del entorno: los sistemas a los que apunta la versión. */
export interface ValidationContext {
  connection: Pick<Connection, 'customer_id' | 'tenant_id' | 'source_system_id'>;
  systems: ReadonlyMap<string, System>;
}

/**
 * Comprobaciones extra que no son estructurales: leer una muestra del origen, canonizarla y pasar Q01–Q09.
 * Llegan con los plugins de conector (PR 5); aquí solo se define el punto de entrada.
 */
export type ExtraCheck = (spec: ConnectionSpec, ctx: ValidationContext) => Promise<Finding[]>;

const f = (code: string, message: string, extra: Partial<Pick<Finding, 'target_id' | 'entity' | 'level'>> = {}): Finding => ({
  level: 'error',
  target_id: null,
  entity: null,
  ...extra,
  code,
  message,
});

/** Validación estructural de una versión. Sin errores, la versión puede pasar a `validada`. */
export function validateSpec(spec: ConnectionSpec, ctx: ValidationContext): Finding[] {
  const out: Finding[] = [];
  const { customer_id: customer, tenant_id: tenant } = ctx.connection;
  /** Disponible para publicar: LIVE y con plugin. PLANNED y WAITING_API se quedan en borrador (diseño §6.1). */
  const available = (sys: System, at: Partial<Pick<Finding, 'target_id'>>): void => {
    if (!publishable(sys.type)) out.push(f('sistema_no_disponible', `${typeMeta(sys.type).label} aún no está disponible: la conexión no se puede publicar con él`, at));
  };

  // Origen: existe, está activo, es del cliente y su tipo lee lo que se pide.
  const source = ctx.systems.get(ctx.connection.source_system_id);
  if (!source) out.push(f('origen_inexistente', 'El sistema de origen no existe'));
  else {
    if (source.status !== 'activo') out.push(f('origen_desactivado', `El origen ${source.name} está desactivado`));
    if (!isSource(source.type)) out.push(f('origen_no_valido', `${typeMeta(source.type).label} no puede ser origen`));
    if (source.owner.customer_id !== customer || source.owner.tenant_id !== tenant || !usableBy(source.type, customer)) {
      out.push(f('origen_ajeno', 'El origen tiene que ser un sistema de esta conexión'));
    }
    available(source, {});
    for (const e of spec.objects) if (!canRead(source.type, e)) out.push(f('objeto_no_legible', `${typeMeta(source.type).label} no lee ${e}`, { entity: e }));
  }

  if (!spec.objects.length) out.push(f('sin_objetos', 'Elige al menos un objeto'));
  if (new Set(spec.objects).size !== spec.objects.length) out.push(f('objeto_repetido', 'Hay objetos repetidos'));
  if (!spec.targets.length) out.push(f('sin_destinos', 'Añade al menos un destino'));

  const ids = new Set<string>();
  const systemsUsed = new Set<string>();
  for (const t of spec.targets) {
    const at = { target_id: t.target_id };
    if (ids.has(t.target_id)) out.push(f('destino_repetido', `El destino ${t.target_id} está repetido`, at));
    ids.add(t.target_id);
    if (systemsUsed.has(t.system_id)) out.push(f('sistema_repetido', 'Un mismo sistema aparece en dos destinos', at));
    systemsUsed.add(t.system_id);

    const sys = ctx.systems.get(t.system_id);
    if (!sys) {
      out.push(f('destino_inexistente', 'El sistema del destino no existe', at));
      continue;
    }
    const label = typeMeta(sys.type).label;
    if (sys.status !== 'activo') out.push(f('destino_desactivado', `${sys.name} está desactivado`, at));
    // ADR 0024: Sur, WM Suite y Manglai son solo de provisión.
    if (!isDataTarget(sys.type)) out.push(f('solo_provision', `${label} es solo de provisión: no recibe datos`, at));
    // Los datos solo van a sistemas del mismo cliente: suyos, o del mismo cliente final de la conexión.
    if (sys.owner.customer_id !== customer || (sys.owner.tenant_id !== null && sys.owner.tenant_id !== tenant) || !usableBy(sys.type, customer)) {
      out.push(f('destino_ajeno', 'El destino es un sistema de otro cliente', at));
    }
    available(sys, at);
    if (!t.objects.length && !t.returns.length) out.push(f('destino_vacio', 'El destino no recibe ni devuelve nada', at));

    const seen = new Set<string>();
    for (const o of t.objects) {
      const where = { ...at, entity: o.entity };
      if (seen.has(o.entity)) out.push(f('objeto_repetido', `${o.entity} está dos veces en el destino`, where));
      seen.add(o.entity);
      if (!spec.objects.includes(o.entity)) out.push(f('objeto_fuera_de_la_conexion', `${o.entity} no está entre los objetos de la conexión`, where));
      if (isDataTarget(sys.type) && !canDeliver(sys.type, o.entity)) out.push(f('objeto_no_admitido', `${label} no recibe ${o.entity}`, where));
      const known = new Set(entityFields(o.entity));
      if (!o.fields.length) out.push(f('contrato_vacio', 'El contrato no tiene campos', where));
      for (const field of o.fields) if (!known.has(field)) out.push(f('campo_desconocido', `${field} no es un campo de ${o.entity}`, where));
      for (const flt of o.filters) if (!known.has(flt.field)) out.push(f('filtro_desconocido', `El filtro usa ${flt.field}, que no es un campo de ${o.entity}`, where));
      const mappable = new Set<string>(MAPPABLE_FIELDS[o.entity]);
      for (const m of o.mapping) if (!known.has(m.canonical) && !mappable.has(m.canonical)) out.push(f('mapping_desconocido', `El mapping apunta a ${m.canonical}, que no es un campo de ${o.entity}`, where));
      const pending = o.mapping.filter((m) => m.status === 'propuesto').length;
      if (pending) out.push(f('mapping_sin_revisar', `${pending} propuestas de mapping sin revisar: no se usan hasta que se aprueben`, { ...where, level: 'aviso' }));
    }
    for (const r of t.returns) {
      const where = { ...at, entity: r.entity };
      if (!canReturn(sys.type, r.entity as Entity)) out.push(f('devolucion_no_admitida', `${label} no devuelve ${r.entity}`, where));
      if (source && !canReturn(source.type, r.entity as Entity)) out.push(f('devolucion_no_escribible', `El origen no admite escribir ${r.entity}`, where));
      const known = new Set(entityFields(r.entity as Entity));
      for (const c of Object.keys(r.writeback)) if (!known.has(c)) out.push(f('campo_desconocido', `${c} no es un campo de ${r.entity}`, where));
    }
  }
  return out;
}

export const hasErrors = (findings: Finding[]): boolean => findings.some((x) => x.level === 'error');
