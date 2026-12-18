'use client';

import type { MasterEntity } from '@brujula/canonical-model';
import { useMemo, useState } from 'react';
import { buttonClass, inputClass } from '@/components/ui';
import { AiProposalItem } from '@/components/ui/ai-proposal';
import type { DestinationOption } from '@/lib/connection-options';

type Op = 'eq' | 'ne' | 'in' | 'not_in' | 'exists' | 'gt' | 'lt';
interface FilterDraft { field: string; op: Op; value: string }
export interface MappingEntry { source: string; canonical: string; status: 'propuesto' | 'aprobado' | 'rechazado'; confidence?: number; decided_by?: string | null }
interface ObjectSpec { entity: MasterEntity; fields: string[]; filters: { field: string; op: Op; value?: unknown }[]; mapping: MappingEntry[] }
interface TargetSpec { target_id: string; system_id: string; objects: ObjectSpec[]; returns: unknown[] }
export interface SpecDraft { objects: MasterEntity[]; trigger: { kind: 'webhook' } | { kind: 'poll'; every_minutes: number }; targets: TargetSpec[] }

const OPS: { op: Op; label: string }[] = [
  { op: 'eq', label: 'es igual a' },
  { op: 'ne', label: 'no es' },
  { op: 'in', label: 'es uno de' },
  { op: 'not_in', label: 'no es ninguno de' },
  { op: 'exists', label: 'tiene valor' },
  { op: 'gt', label: 'es mayor que' },
  { op: 'lt', label: 'es menor que' },
];

/** Lo que se escribe en el campo de valor, al formato del filtro: listas separadas por comas y números para > y <. */
function toFilter(f: FilterDraft): ObjectSpec['filters'][number] {
  if (f.op === 'exists') return { field: f.field, op: f.op };
  if (f.op === 'in' || f.op === 'not_in') return { field: f.field, op: f.op, value: f.value.split(',').map((v) => v.trim()).filter(Boolean) };
  if (f.op === 'gt' || f.op === 'lt') return { field: f.field, op: f.op, value: Number(f.value.replace(',', '.')) };
  return { field: f.field, op: f.op, value: f.value };
}
const STATUS_LABEL: Record<MappingEntry['status'], string> = { propuesto: 'Propuesto por la IA', aprobado: 'Aprobado', rechazado: 'Rechazado' };
const STATUS_MARK: Record<MappingEntry['status'], string> = { propuesto: '?', aprobado: '✓', rechazado: '✕' };

const fromFilter = (f: ObjectSpec['filters'][number]): FilterDraft => ({
  field: f.field, op: f.op, value: Array.isArray(f.value) ? f.value.join(', ') : f.value === undefined ? '' : String(f.value),
});

/**
 * Editor del borrador de una conexión (plan, PR 10): a qué destinos entrega, qué objetos, qué campos y con qué
 * filtros, y qué campos propios del origen (`x_*`) se aceptan. Las propuestas las añade la IA desde el servidor;
 * aquí se aprueban o se rechazan, y quien guarda queda como quien decidió. Las devoluciones se conservan tal cual. Escribe el borrador en
 * un campo oculto `spec`; validar y publicar lo hace el servidor.
 */
export function SpecEditor({ initial, options, entityLabels, readOnly }: {
  initial: SpecDraft;
  options: DestinationOption[];
  entityLabels: Record<MasterEntity, string>;
  readOnly: boolean;
}) {
  const [targets, setTargets] = useState<Record<string, { objects: Partial<Record<MasterEntity, { fields: string[]; filters: FilterDraft[]; mapping: MappingEntry[] }>>; returns: unknown[] }>>(() =>
    Object.fromEntries(initial.targets.map((t) => [t.system_id, {
      returns: t.returns,
      objects: Object.fromEntries(t.objects.map((o) => [o.entity, { fields: o.fields, filters: o.filters.map(fromFilter), mapping: o.mapping }])),
    }])),
  );

  const spec = useMemo((): SpecDraft => {
    const out: TargetSpec[] = [];
    for (const opt of options) {
      const t = targets[opt.system_id];
      if (!t) continue;
      out.push({
        target_id: opt.target_id,
        system_id: opt.system_id,
        returns: t.returns,
        objects: (Object.entries(t.objects) as [MasterEntity, { fields: string[]; filters: FilterDraft[]; mapping: MappingEntry[] }][])
          .map(([entity, o]) => ({ entity, fields: o.fields, filters: o.filters.filter((f) => f.field).map(toFilter), mapping: o.mapping })),
      });
    }
    const objects = [...new Set(out.flatMap((t) => t.objects.map((o) => o.entity)))];
    return { objects, trigger: initial.trigger, targets: out };
  }, [targets, options, initial.trigger]);

  const update = (systemId: string, fn: (t: (typeof targets)[string]) => (typeof targets)[string] | null): void =>
    setTargets((cur) => {
      const r = fn(cur[systemId] ?? { objects: {}, returns: [] });
      const rest = Object.fromEntries(Object.entries(cur).filter(([k]) => k !== systemId));
      return r ? { ...rest, [systemId]: r } : rest;
    });

  if (!options.length) {
    return <p className="text-text-muted">No tienes destinos disponibles. Añade uno desde Sistemas (por ejemplo, Norte o Avocat) y vuelve aquí.</p>;
  }

  return (
    <div className="grid gap-4">
      <input type="hidden" name="spec" value={JSON.stringify(spec)} />
      {options.map((opt) => {
        const t = targets[opt.system_id];
        const on = Boolean(t);
        return (
          <fieldset key={opt.system_id} className="grid gap-3 rounded-lg border border-border p-4" disabled={readOnly}>
            <legend className="px-1 font-semibold">{opt.name}</legend>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={on} onChange={(e) => update(opt.system_id, () => (e.target.checked ? { objects: {}, returns: [] } : null))} />
              Enviar a {opt.name}
            </label>
            {on && t && (
              <div className="grid gap-3">
                {(Object.entries(opt.objects) as [MasterEntity, string[]][]).map(([entity, fields]) => {
                  const o = t.objects[entity];
                  const id = `${opt.system_id}-${entity}`;
                  return (
                    <div key={entity} className="grid gap-2 rounded-md bg-surface-muted p-3">
                      <label className="flex items-center gap-2 font-semibold">
                        <input
                          type="checkbox"
                          checked={Boolean(o)}
                          onChange={(e) => update(opt.system_id, (cur) => {
                            const rest = Object.fromEntries(Object.entries(cur.objects).filter(([k]) => k !== entity));
                            return { ...cur, objects: e.target.checked ? { ...rest, [entity]: { fields: [...fields], filters: [], mapping: [] } } : rest };
                          })}
                        />
                        {entityLabels[entity]}
                      </label>
                      {o && (
                        <>
                          <fieldset className="grid gap-1">
                            <legend className="mb-1 text-label">Campos que se envían</legend>
                            <div className="flex flex-wrap gap-x-4 gap-y-1">
                              {fields.map((f) => (
                                <label key={f} className="flex items-center gap-1.5 font-mono text-secondary">
                                  <input
                                    type="checkbox"
                                    checked={o.fields.includes(f)}
                                    onChange={(e) => update(opt.system_id, (cur) => {
                                      const prev = cur.objects[entity];
                                      if (!prev) return cur;
                                      const next = e.target.checked ? [...prev.fields, f] : prev.fields.filter((x) => x !== f);
                                      return { ...cur, objects: { ...cur.objects, [entity]: { ...prev, fields: fields.filter((x) => next.includes(x)) } } };
                                    })}
                                  />
                                  {f}
                                </label>
                              ))}
                            </div>
                          </fieldset>
                          <fieldset className="grid gap-2">
                            <legend className="mb-1 text-label">Filtros (se tienen que cumplir todos)</legend>
                            {o.filters.length === 0 && <p className="text-secondary text-text-muted">Sin filtros: se envía todo.</p>}
                            {o.filters.map((flt, i) => {
                              const set = (patch: Partial<FilterDraft>): void => update(opt.system_id, (cur) => {
                                const prev = cur.objects[entity];
                                if (!prev) return cur;
                                const filters = prev.filters.map((x, j) => (j === i ? { ...x, ...patch } : x));
                                return { ...cur, objects: { ...cur.objects, [entity]: { ...prev, filters } } };
                              });
                              return (
                                <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
                                  <label className="grid gap-1 text-label">
                                    Campo
                                    <select className={inputClass} value={flt.field} onChange={(e) => set({ field: e.target.value })} id={`${id}-f${i}`}>
                                      {fields.map((f) => <option key={f} value={f}>{f}</option>)}
                                    </select>
                                  </label>
                                  <label className="grid gap-1 text-label">
                                    Condición
                                    <select className={inputClass} value={flt.op} onChange={(e) => set({ op: e.target.value as Op })}>
                                      {OPS.map((x) => <option key={x.op} value={x.op}>{x.label}</option>)}
                                    </select>
                                  </label>
                                  <label className="grid gap-1 text-label">
                                    Valor{flt.op === 'in' || flt.op === 'not_in' ? ' (separados por comas)' : ''}
                                    <input className={inputClass} value={flt.value} disabled={flt.op === 'exists'} onChange={(e) => set({ value: e.target.value })} />
                                  </label>
                                  <button
                                    type="button"
                                    className={buttonClass.secondary}
                                    onClick={() => update(opt.system_id, (cur) => {
                                      const prev = cur.objects[entity];
                                      if (!prev) return cur;
                                      return { ...cur, objects: { ...cur.objects, [entity]: { ...prev, filters: prev.filters.filter((_, j) => j !== i) } } };
                                    })}
                                  >
                                    Quitar
                                  </button>
                                </div>
                              );
                            })}
                            <div>
                              <button
                                type="button"
                                className={buttonClass.secondary}
                                onClick={() => update(opt.system_id, (cur) => {
                                  const prev = cur.objects[entity];
                                  if (!prev) return cur;
                                  return { ...cur, objects: { ...cur.objects, [entity]: { ...prev, filters: [...prev.filters, { field: fields[0] ?? '', op: 'eq', value: '' }] } } };
                                })}
                              >
                                Añadir filtro
                              </button>
                            </div>
                          </fieldset>
                          {o.mapping.length > 0 && (
                            <fieldset className="grid gap-2">
                              <legend className="mb-1 text-label">Campos propios del origen</legend>
                              <ul className="grid gap-1.5">
                                {o.mapping.map((m, i) => {
                                  const decide = (status: MappingEntry['status']): void => update(opt.system_id, (cur) => {
                                    const prev = cur.objects[entity];
                                    if (!prev) return cur;
                                    const mapping = prev.mapping.map((x, j) => (j === i ? { ...x, status, decided_by: null } : x));
                                    return { ...cur, objects: { ...cur.objects, [entity]: { ...prev, mapping } } };
                                  });
                                  return (
                                    <AiProposalItem key={m.source} proposed={m.status === 'propuesto'} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2 py-1.5">
                                      <span className="font-mono text-secondary">{m.source} → {m.canonical}</span>
                                      <span className="text-secondary text-text-muted">
                                        <span aria-hidden="true">{STATUS_MARK[m.status]} </span>{STATUS_LABEL[m.status]}
                                        {m.confidence !== undefined && <> · <span className="tabular-nums">{m.confidence} %</span> de confianza</>}
                                      </span>
                                      {!readOnly && (
                                        <span className="ml-auto flex gap-2">
                                          {m.status !== 'aprobado' && (
                                            <button type="button" className={buttonClass.secondary} onClick={() => decide('aprobado')} aria-label={`Aprobar ${m.source} → ${m.canonical}`}>Aprobar</button>
                                          )}
                                          {m.status !== 'rechazado' && (
                                            <button type="button" className={buttonClass.secondary} onClick={() => decide('rechazado')} aria-label={`Rechazar ${m.source} → ${m.canonical}`}>Rechazar</button>
                                          )}
                                        </span>
                                      )}
                                    </AiProposalItem>
                                  );
                                })}
                              </ul>
                              <p className="text-secondary text-text-muted">Solo lo aprobado se lee del origen y se entrega. Al guardar, quedas como quien lo decidió.</p>
                            </fieldset>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </fieldset>
        );
      })}
    </div>
  );
}
