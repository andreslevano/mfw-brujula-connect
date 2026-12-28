import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { BigQuery } from '@google-cloud/bigquery';
import { z } from 'zod';
import type { Runtime } from './runtime.js';

/**
 * `audit.access_events` (diseño §3.1 y §7, plan PR 11): cada vista de plataforma deja un evento con quién, qué vista,
 * de qué cliente y con qué filtros. Solo inserción. Nunca datos del cliente: solo identificadores y recuentos.
 */
export const accessEventSchema = z
  .object({
    ts: z.iso.datetime({ offset: true }),
    actor_uid: z.string(),
    actor_email: z.string(),
    actor_role: z.string(),
    /** `plataforma.clientes`, `plataforma.conexiones`, `plataforma.salud`, `plataforma.accesos`. */
    view: z.string(),
    /** El cliente que se mira; `null` en las vistas de todos los clientes. */
    customer_id: z.string().nullable(),
    /** Filtros aplicados, como `clave=valor` separados por `&`. */
    filters: z.string().nullable(),
    /** Cuántas filas vio. */
    results: z.number().int().nullable(),
  })
  .strict();
export type AccessEvent = z.infer<typeof accessEventSchema>;
export type AccessEventInput = Omit<AccessEvent, 'ts'>;

export interface AccessEventQuery {
  since?: string;
  customerId?: string;
  limit?: number;
}

export interface AccessEventStore {
  record(e: AccessEventInput): Promise<void>;
  /** De más reciente a más antiguo. */
  query(q: AccessEventQuery): Promise<AccessEvent[]>;
}

const toRow = (e: AccessEventInput): AccessEvent => accessEventSchema.parse({ ts: new Date().toISOString(), ...e });

function filter(rows: AccessEvent[], q: AccessEventQuery): AccessEvent[] {
  return rows
    .filter((r) => (!q.since || r.ts >= q.since) && (!q.customerId || r.customer_id === q.customerId))
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.ts === b.r.ts ? b.i - a.i : a.r.ts < b.r.ts ? 1 : -1))
    .slice(0, q.limit ?? 200)
    .map(({ r }) => r);
}

export class MemoryAccessEventStore implements AccessEventStore {
  readonly rows: AccessEvent[] = [];
  async record(e: AccessEventInput): Promise<void> {
    this.rows.push(toRow(e));
  }
  async query(q: AccessEventQuery): Promise<AccessEvent[]> {
    return filter(this.rows, q);
  }
}

/** Solo para local: un JSONL de solo añadir, como el lineage. */
export class FileAccessEventStore implements AccessEventStore {
  constructor(private readonly path: string) {}
  async record(e: AccessEventInput): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    await appendFile(this.path, `${JSON.stringify(toRow(e))}\n`);
  }
  async query(q: AccessEventQuery): Promise<AccessEvent[]> {
    const text = await readFile(this.path, 'utf8').catch(() => '');
    return filter(text.split('\n').filter(Boolean).map((l) => accessEventSchema.parse(JSON.parse(l))), q);
  }
}

export class BigQueryAccessEventStore implements AccessEventStore {
  constructor(
    private readonly project: string,
    private readonly bq = new BigQuery({ projectId: project }),
  ) {}
  async record(e: AccessEventInput): Promise<void> {
    await this.bq.dataset('audit').table('access_events').insert([toRow(e)]);
  }
  async query(q: AccessEventQuery): Promise<AccessEvent[]> {
    const params: Record<string, unknown> = {
      since: q.since ?? new Date(Date.now() - 90 * 86_400_000).toISOString(),
      limit: Math.min(q.limit ?? 200, 5_000),
    };
    const where = ['ts >= TIMESTAMP(@since)'];
    if (q.customerId) {
      where.push('customer_id = @customerId');
      params.customerId = q.customerId;
    }
    const [rows] = await this.bq.query({
      query: `SELECT * EXCEPT(ts), FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%E3SZ', ts) AS ts
              FROM \`${this.project}.audit.access_events\`
              WHERE ${where.join(' AND ')} ORDER BY ts DESC LIMIT @limit`,
      params,
    });
    return z.array(accessEventSchema).parse(rows);
  }
}

export function createAccessEventStore(rt: Runtime): AccessEventStore {
  return rt.isLocal ? new FileAccessEventStore(join(rt.localDir, 'access_events.jsonl')) : new BigQueryAccessEventStore(rt.project);
}
