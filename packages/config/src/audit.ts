import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { BigQuery } from '@google-cloud/bigquery';
import { sha256Hex, type Runtime } from '@brujula/shared';
import { z } from 'zod';

/**
 * Fila de `audit.config_changes`: quién cambió qué configuración, con el antes y el después.
 * Solo inserción, como el lineage. El diff nunca lleva secretos: solo hay referencias y se tapan por si acaso.
 */
export const configChangeSchema = z
  .object({
    ts: z.iso.datetime({ offset: true }),
    actor: z.string(),
    role: z.string(),
    /** Cliente dueño de lo que cambió (diseño multicliente §5.2). */
    customer_id: z.string(),
    object_type: z.enum(['sistema', 'conexion', 'destino', 'ruta']),
    object_id: z.string(),
    tenant_id: z.string().nullable(),
    version: z.number().int().nullable(),
    action: z.string(),
    before_sha256: z.string().nullable(),
    after_sha256: z.string().nullable(),
    /** JSON con la lista de cambios `{ path, before, after }`. */
    diff: z.string(),
  })
  .strict();
export type ConfigChange = z.infer<typeof configChangeSchema>;

export interface ConfigAuditQuery {
  customerId: string;
  objectId?: string;
  /** El objeto y lo que cuelga de él: `con_x` trae también `con_x/destino`. */
  objectPrefix?: string;
  tenantId?: string;
  limit?: number;
}

export interface ConfigAuditStore {
  record(row: ConfigChange): Promise<void>;
  /** De más reciente a más antigua. */
  query(q: ConfigAuditQuery): Promise<ConfigChange[]>;
}

const SENSITIVE = /(password|token|api_?key|client_secret|secret_value)$/i;

/** JSON estable: mismas claves en el mismo orden dan el mismo hash. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableJson((value as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}
export const shaOf = (value: unknown): string | null => (value === null || value === undefined ? null : sha256Hex(stableJson(value)));

export interface Change {
  path: string;
  before: unknown;
  after: unknown;
}

/** Cambios hoja a hoja entre dos objetos. Las listas se comparan enteras. */
export function diff(before: unknown, after: unknown, path = ''): Change[] {
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  if (isObj(before) && isObj(after)) {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .sort()
      .flatMap((k) => diff(before[k], after[k], path ? `${path}.${k}` : k));
  }
  if (stableJson(before) === stableJson(after)) return [];
  const redact = (v: unknown): unknown => (SENSITIVE.test(path) && v !== undefined && v !== null ? '[sustituido]' : (v ?? null));
  return [{ path: path || '.', before: redact(before), after: redact(after) }];
}

export class MemoryConfigAuditStore implements ConfigAuditStore {
  readonly rows: ConfigChange[] = [];
  async record(row: ConfigChange): Promise<void> {
    this.rows.push(configChangeSchema.parse(row));
  }
  async query(q: ConfigAuditQuery): Promise<ConfigChange[]> {
    return filter(this.rows, q);
  }
}

/** Solo en local: BigQuery no tiene emulador. */
export class FileConfigAuditStore implements ConfigAuditStore {
  constructor(private readonly path: string) {}
  async record(row: ConfigChange): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    await appendFile(this.path, `${JSON.stringify(configChangeSchema.parse(row))}\n`);
  }
  async query(q: ConfigAuditQuery): Promise<ConfigChange[]> {
    const text = await readFile(this.path, 'utf8').catch(() => '');
    return filter(text.split('\n').filter(Boolean).map((l) => configChangeSchema.parse(JSON.parse(l))), q);
  }
}

function filter(rows: ConfigChange[], q: ConfigAuditQuery): ConfigChange[] {
  return rows
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => r.customer_id === q.customerId && (!q.objectId || r.object_id === q.objectId) && (!q.objectPrefix || r.object_id === q.objectPrefix || r.object_id.startsWith(`${q.objectPrefix}/`)) && (!q.tenantId || r.tenant_id === q.tenantId))
    .sort((a, b) => (a.r.ts === b.r.ts ? b.i - a.i : a.r.ts < b.r.ts ? 1 : -1))
    .slice(0, q.limit ?? 200)
    .map(({ r }) => r);
}

export class BigQueryConfigAuditStore implements ConfigAuditStore {
  constructor(
    private readonly project: string,
    private readonly bq = new BigQuery({ projectId: project }),
  ) {}
  async record(row: ConfigChange): Promise<void> {
    await this.bq.dataset('audit').table('config_changes').insert([configChangeSchema.parse(row)]);
  }
  async query(q: ConfigAuditQuery): Promise<ConfigChange[]> {
    // Siempre filtrado por cliente: la consulta no puede devolver lo de otro.
    const where = ['ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 730 DAY)', 'customer_id = @customerId'];
    const params: Record<string, unknown> = { limit: Math.min(q.limit ?? 200, 5_000), customerId: q.customerId };
    if (q.objectId) {
      where.push('object_id = @objectId');
      params.objectId = q.objectId;
    }
    if (q.objectPrefix) {
      where.push("(object_id = @objectPrefix OR STARTS_WITH(object_id, CONCAT(@objectPrefix, '/')))");
      params.objectPrefix = q.objectPrefix;
    }
    if (q.tenantId) {
      where.push('tenant_id = @tenantId');
      params.tenantId = q.tenantId;
    }
    const [rows] = await this.bq.query({
      query: `SELECT * EXCEPT(ts), FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%E3SZ', ts) AS ts
              FROM \`${this.project}.audit.config_changes\` WHERE ${where.join(' AND ')} ORDER BY ts DESC LIMIT @limit`,
      params,
    });
    return z.array(configChangeSchema).parse(rows);
  }
}

export function createConfigAuditStore(rt: Runtime): ConfigAuditStore {
  return rt.isLocal ? new FileConfigAuditStore(join(rt.localDir, 'config_changes.jsonl')) : new BigQueryConfigAuditStore(rt.project);
}
