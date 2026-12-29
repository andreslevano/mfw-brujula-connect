import type { ConfigChange } from '@brujula/config';
import type { Role } from '@brujula/shared/domain';
import { fmtDateTime, maskEmail, plural } from '@/lib/format';
import { Code, Table } from './ui';

const OBJECT: Record<ConfigChange['object_type'], string> = { sistema: 'Sistema', conexion: 'Conexión', destino: 'Destino', ruta: 'Ruta de los datos' };
const ACTION: Record<string, string> = {
  crear: 'Creado', editar: 'Editado', credencial: 'Credencial cambiada', probar: 'Prueba correcta', probar_con_error: 'Prueba con error',
  crear_firma: 'Firma generada', rotar_firma: 'Firma rotada', guardar_borrador: 'Borrador guardado', validar: 'Validada',
  validar_con_errores: 'Validada con errores', publicar: 'Publicada', rollback: 'Vuelta a la versión anterior',
  activar: 'Activado', desactivar: 'Desactivado', usar_conexion: 'Pasa a la conexión', volver_v1: 'Vuelve a la v1',
};

interface Change { path: string; before: unknown; after: unknown }
function changes(diff: string): Change[] {
  try {
    const v = JSON.parse(diff) as unknown;
    return Array.isArray(v) ? (v as Change[]).filter((c) => c && typeof c.path === 'string') : [];
  } catch {
    return [];
  }
}
const show = (v: unknown): string => {
  const s = v === null || v === undefined ? '—' : typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 120 ? `${s.slice(0, 117)}…` : s;
};

/** Historial de cambios de configuración: quién, cuándo, qué y, desplegado, el antes y el después de cada campo. */
export function ConfigHistory({ rows, role, caption = 'Historial de cambios', showObject = false }: { rows: ConfigChange[]; role: Role; caption?: string; showObject?: boolean }) {
  return (
    <Table
      caption={caption}
      rows={rows}
      rowKey={(r, i) => `${r.ts}-${r.object_id}-${i}`}
      empty="Aún no hay cambios registrados."
      columns={[
        { head: 'Fecha', cell: (r) => <span className="whitespace-nowrap tabular-nums">{fmtDateTime(r.ts)}</span> },
        ...(showObject ? [{ head: 'Objeto', cell: (r: ConfigChange) => <span className="grid">{OBJECT[r.object_type]}<Code>{r.object_id}</Code></span> }] : []),
        { head: 'Cambio', cell: (r) => <span className="grid">{ACTION[r.action] ?? r.action}{r.version !== null && <span className="text-secondary text-text-muted tabular-nums">versión {r.version}</span>}</span> },
        { head: 'Quién', cell: (r) => <span className="break-words">{r.actor.includes('@') ? maskEmail(role, r.actor) : r.actor}</span> },
        {
          head: 'Detalle',
          cell: (r) => {
            const list = changes(r.diff);
            if (!list.length) return '—';
            return (
              <details>
                <summary className="cursor-pointer text-link">{plural(list.length, 'campo', 'campos')}</summary>
                <ul className="mt-2 grid gap-1.5">
                  {list.slice(0, 40).map((c) => (
                    <li key={c.path} className="grid">
                      <Code>{c.path}</Code>
                      <span className="break-words text-secondary text-text-muted">{show(c.before)} → {show(c.after)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            );
          },
        },
      ]}
    />
  );
}
