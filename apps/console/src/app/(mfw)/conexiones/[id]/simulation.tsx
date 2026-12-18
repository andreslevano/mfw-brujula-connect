'use client';

import type { MasterEntity } from '@brujula/canonical-model';
import { useFormState, useFormStatus } from 'react-dom';
import { buttonClass, inputClass, Table } from '@/components/ui';
import { simulateConnectionAction, type SimulationState } from '@/lib/actions';

type Row = NonNullable<SimulationState['rows']>[number];
const OUTCOME: Record<Row['targets'][number]['outcome'], [string, string]> = {
  se_envia: ['✓', 'Se envía'],
  filtrado: ['–', 'No pasa el filtro'],
  cuarentena: ['✕', 'Cuarentena'],
  tarea_manual: ['•', 'Tarea manual'],
};

function Submit() {
  const { pending } = useFormStatus();
  return <button type="submit" className={buttonClass.secondary} disabled={pending}>{pending ? 'Simulando…' : 'Simular'}</button>;
}

/**
 * Prueba la versión que se edita con unos registros reales del origen (plan, PR 10). No envía ni guarda nada; solo
 * enseña qué pasaría con cada registro en cada destino, con la causa y los nombres de los campos que saldrían.
 */
export function SimulationPanel({ connection, entities, labels, targets }: {
  connection: string;
  entities: MasterEntity[];
  labels: Record<MasterEntity, string>;
  targets: Record<string, string>;
}) {
  const [result, action] = useFormState(simulateConnectionAction, null);
  const rows = result?.rows ?? [];
  const ids = [...new Set(rows.flatMap((r) => r.targets.map((t) => t.target_id)))];
  return (
    <div className="grid gap-3">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="connection" value={connection} />
        <label className="grid gap-1 text-label">
          Objeto
          <select name="entity" className={inputClass} defaultValue={entities[0]}>
            {entities.map((e) => <option key={e} value={e}>{labels[e]}</option>)}
          </select>
        </label>
        <Submit />
      </form>
      <p role="status" className={result ? `text-secondary ${result.ok ? 'text-success-text' : 'text-danger-text'}` : 'sr-only'}>{result?.message}</p>
      {rows.length > 0 && (
        <Table<Row>
          caption={`Simulación de ${result?.entity ? labels[result.entity].toLowerCase() : 'registros'}`}
          rowKey={(r) => r.key}
          empty="Sin registros."
          rows={rows}
          columns={[
            { head: 'Registro', cell: (r) => <span className="font-mono text-secondary">{r.key}</span> },
            ...ids.map((id) => ({
              head: targets[id] ?? id,
              cell: (r: Row) => {
                const t = r.targets.find((x) => x.target_id === id);
                if (!t) return '—';
                const [mark, label] = OUTCOME[t.outcome];
                return (
                  <span className="grid gap-0.5">
                    <span className={t.outcome === 'cuarentena' ? 'text-danger-text' : t.outcome === 'se_envia' ? 'text-success-text' : 'text-text'}>
                      <span aria-hidden="true">{mark} </span>{label}
                    </span>
                    {t.cause && <span className="text-secondary text-text-muted">{t.cause}</span>}
                    {t.fields.length > 0 && <span className="font-mono text-secondary text-text-muted">{t.fields.join(', ')}</span>}
                  </span>
                );
              },
            })),
          ]}
        />
      )}
    </div>
  );
}
