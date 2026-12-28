import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { BigQuery } from '@google-cloud/bigquery';
import { z } from 'zod';
import { MFW_CUSTOMER_ID } from './domain.js';
import type { Envelope } from './envelope.js';
import type { Runtime } from './runtime.js';

/** Fila de `audit.lineage` (sección 8.2). Nunca lleva el payload: solo su hash. */
export const lineageRowSchema = z
  .object({
    ts: z.iso.datetime({ offset: true }),
    trace_id: z.string(),
    event_id: z.string().nullable(),
    tenant_id: z.string().nullable(),
    component: z.enum(['ingress', 'orchestrator', 'erp-connector', 'pipeline', 'console']),
    action: z.string(),
    object: z.string().nullable(),
    object_key: z.string().nullable(),
    source_field: z.string().nullable(),
    target_system: z.string().nullable(),
    target_field: z.string().nullable(),
    result: z.string(),
    http_status: z.number().int().nullable(),
    payload_sha256: z.string().nullable(),
    actor: z.string(),
    /** Al final: BigQuery solo admite columnas nuevas detrás de las que hay. `null` en filas anteriores a la v1.4 (MFW). */
    customer_id: z.string().nullable(),
  })
  .strict();
export type LineageRow = z.infer<typeof lineageRowSchema>;
export type LineageInput = Partial<LineageRow> & Pick<LineageRow, 'component' | 'action' | 'result' | 'trace_id'>;

export function lineageRow(input: LineageInput): LineageRow {
  return lineageRowSchema.parse({
    ts: new Date().toISOString(),
    event_id: null,
    tenant_id: null,
    object: null,
    object_key: null,
    source_field: null,
    target_system: null,
    target_field: null,
    http_status: null,
    payload_sha256: null,
    actor: 'sistema',
    customer_id: null,
    ...input,
  });
}

/** Campos de lineage comunes a un evento del bus. */
export function lineageOf(e: Envelope): Pick<LineageRow, 'trace_id' | 'event_id' | 'customer_id' | 'tenant_id' | 'object' | 'object_key'> {
  return {
    trace_id: e.trace_id,
    event_id: e.event_id,
    customer_id: e.customer_id,
    tenant_id: e.tenant_id,
    object: e.object,
    object_key: e.object_key,
  };
}

export interface LineageQuery {
  /** Las filas sin cliente (anteriores a la v1.4) son de MobilityForWork. */
  customerId?: string;
  tenantId?: string;
  traceId?: string;
  actions?: string[];
  excludeActions?: string[];
  results?: string[];
  since?: string;
  limit?: number;
}

export const TIME_ZONE = 'Europe/Madrid';

export interface DeliveryStats {
  deliveries: number;
  /** Entregas por hora local, de 0 a 23. */
  by_hour: number[];
  /** Desde que `ingress` recibe el aviso hasta la entrega. `null` sin datos. */
  p95_ms: number | null;
}

/** Entregas de un destino para un cliente final desde `since` (estado por destino, plan PR 9). Solo recuentos y fechas. */
export interface DestinationStats {
  tenant_id: string | null;
  target: string;
  /** Entregados, contando los que el destino ya tenía (`duplicado`). */
  delivered: number;
  rejected: number;
  errors: number;
  parked: number;
  last_delivered: string | null;
  last_error: string | null;
}

export interface LineageStore {
  record(rows: LineageInput[]): Promise<void>;
  /** De más reciente a más antigua. */
  query(q: LineageQuery): Promise<LineageRow[]>;
  stats(since: string, customerId?: string): Promise<DeliveryStats>;
  destinations(since: string, customerId: string): Promise<DestinationStats[]>;
}

const OK = new Set(['entregado', 'duplicado']);
const FAILED = new Set(['error', 'rechazado']);

function computeDestinations(all: LineageRow[], since: string, customerId: string): DestinationStats[] {
  const out = new Map<string, DestinationStats>();
  for (const r of all) {
    if (r.action !== 'entrega' || !r.target_system || r.ts < since || !ofCustomer(r, customerId)) continue;
    const key = `${r.tenant_id ?? ''}|${r.target_system}`;
    const d = out.get(key) ?? { tenant_id: r.tenant_id, target: r.target_system, delivered: 0, rejected: 0, errors: 0, parked: 0, last_delivered: null, last_error: null };
    if (OK.has(r.result)) {
      d.delivered++;
      if (!d.last_delivered || r.ts > d.last_delivered) d.last_delivered = r.ts;
    } else if (FAILED.has(r.result)) {
      if (r.result === 'error') d.errors++;
      else d.rejected++;
      if (!d.last_error || r.ts > d.last_error) d.last_error = r.ts;
    } else if (r.result === 'aparcado') d.parked++;
    out.set(key, d);
  }
  return [...out.values()];
}

export function ofCustomer(r: Pick<LineageRow, 'customer_id'>, customerId: string): boolean {
  return r.customer_id === customerId || (r.customer_id === null && customerId === MFW_CUSTOMER_ID);
}

const hourFormat = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', hourCycle: 'h23' });

function computeStats(all: LineageRow[], since: string, customerId?: string): DeliveryStats {
  const rows = customerId ? all.filter((r) => ofCustomer(r, customerId)) : all;
  const received = new Map<string, number>();
  for (const r of rows) if (r.action === 'recepcion') received.set(r.trace_id, Date.parse(r.ts));
  const by_hour = Array.from({ length: 24 }, () => 0);
  const latencies: number[] = [];
  let deliveries = 0;
  for (const r of rows) {
    if (r.action !== 'entrega' || r.result !== 'entregado' || r.ts < since) continue;
    deliveries++;
    const hour = Number(hourFormat.format(new Date(r.ts)));
    by_hour[hour] = (by_hour[hour] ?? 0) + 1;
    const start = received.get(r.trace_id);
    if (start !== undefined) latencies.push(Date.parse(r.ts) - start);
  }
  latencies.sort((a, b) => a - b);
  return { deliveries, by_hour, p95_ms: latencies[Math.max(0, Math.ceil(latencies.length * 0.95) - 1)] ?? null };
}

export class MemoryLineageStore implements LineageStore {
  readonly rows: LineageRow[] = [];
  async record(rows: LineageInput[]): Promise<void> {
    this.rows.push(...rows.map(lineageRow));
  }
  async query(q: LineageQuery): Promise<LineageRow[]> {
    return filterRows(this.rows, q);
  }
  async stats(since: string, customerId?: string): Promise<DeliveryStats> {
    return computeStats(this.rows, since, customerId);
  }
  async destinations(since: string, customerId: string): Promise<DestinationStats[]> {
    return computeDestinations(this.rows, since, customerId);
  }
}

/** Solo para local: BigQuery no tiene emulador, así que el lineage va a un JSONL de solo añadir. */
export class FileLineageStore implements LineageStore {
  constructor(private readonly path: string) {}
  async record(rows: LineageInput[]): Promise<void> {
    if (!rows.length) return;
    await mkdir(dirname(this.path), { recursive: true });
    await appendFile(this.path, rows.map((r) => `${JSON.stringify(lineageRow(r))}\n`).join(''));
  }
  private async all(): Promise<LineageRow[]> {
    const text = await readFile(this.path, 'utf8').catch(() => '');
    return text
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as LineageRow);
  }
  async query(q: LineageQuery): Promise<LineageRow[]> {
    return filterRows(await this.all(), q);
  }
  async stats(since: string, customerId?: string): Promise<DeliveryStats> {
    return computeStats(await this.all(), since, customerId);
  }
  async destinations(since: string, customerId: string): Promise<DestinationStats[]> {
    return computeDestinations(await this.all(), since, customerId);
  }
}

function filterRows(rows: LineageRow[], q: LineageQuery): LineageRow[] {
  return rows
    .filter(
      (r) =>
        (!q.customerId || ofCustomer(r, q.customerId)) &&
        (!q.tenantId || r.tenant_id === q.tenantId) &&
        (!q.traceId || r.trace_id === q.traceId) &&
        (!q.actions || q.actions.includes(r.action)) &&
        !q.excludeActions?.includes(r.action) &&
        (!q.results || q.results.includes(r.result)) &&
        (!q.since || r.ts >= q.since),
    )
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.ts === b.r.ts ? b.i - a.i : a.r.ts < b.r.ts ? 1 : -1))
    .slice(0, q.limit ?? 500)
    .map(({ r }) => r);
}

export class BigQueryLineageStore implements LineageStore {
  constructor(
    private readonly project: string,
    private readonly bq = new BigQuery({ projectId: project }),
  ) {}
  async record(rows: LineageInput[]): Promise<void> {
    for (let i = 0; i < rows.length; i += 500) {
      await this.bq.dataset('audit').table('lineage').insert(rows.slice(i, i + 500).map(lineageRow));
    }
  }
  async query(q: LineageQuery): Promise<LineageRow[]> {
    // Siempre acotado por partición: sin `since` mira los últimos 30 días.
    const params: Record<string, unknown> = {
      since: q.since ?? new Date(Date.now() - 30 * 86_400_000).toISOString(),
      limit: Math.min(q.limit ?? 500, 50_000),
    };
    const where = ['ts >= TIMESTAMP(@since)'];
    const add = (clause: string, name: string, value: unknown): void => {
      if (value === undefined) return;
      where.push(clause);
      params[name] = value;
    };
    add('(customer_id = @customerId OR (customer_id IS NULL AND @customerId = @mfw))', 'customerId', q.customerId);
    if (q.customerId !== undefined) params.mfw = MFW_CUSTOMER_ID;
    add('tenant_id = @tenantId', 'tenantId', q.tenantId);
    add('trace_id = @traceId', 'traceId', q.traceId);
    add('action IN UNNEST(@actions)', 'actions', q.actions);
    add('action NOT IN UNNEST(@excluded)', 'excluded', q.excludeActions);
    add('result IN UNNEST(@results)', 'results', q.results);
    const [rows] = await this.bq.query({
      query: `SELECT * EXCEPT(ts), FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%E3SZ', ts) AS ts
              FROM \`${this.project}.audit.lineage\`
              WHERE ${where.join(' AND ')} ORDER BY ts DESC LIMIT @limit`,
      params,
    });
    return z.array(lineageRowSchema).parse(rows);
  }
  async stats(since: string, customerId?: string): Promise<DeliveryStats> {
    const scope = customerId ? 'AND (customer_id = @customerId OR (customer_id IS NULL AND @customerId = @mfw))' : '';
    const [rows] = await this.bq.query({
      query: `WITH rows_today AS (
                SELECT trace_id, ts, action, result FROM \`${this.project}.audit.lineage\`
                WHERE ts >= TIMESTAMP(@since) AND action IN ('recepcion', 'entrega') ${scope}
              ),
              received AS (SELECT trace_id, MIN(ts) AS t0 FROM rows_today WHERE action = 'recepcion' GROUP BY trace_id),
              delivered AS (SELECT trace_id, ts FROM rows_today WHERE action = 'entrega' AND result = 'entregado'),
              p95 AS (
                SELECT APPROX_QUANTILES(TIMESTAMP_DIFF(d.ts, r.t0, MILLISECOND), 100)[OFFSET(95)] AS ms
                FROM delivered d JOIN received r USING (trace_id)
              )
              SELECT EXTRACT(HOUR FROM ts AT TIME ZONE '${TIME_ZONE}') AS hour, COUNT(*) AS n, (SELECT ms FROM p95) AS p95_ms
              FROM delivered GROUP BY hour`,
      params: customerId ? { since, customerId, mfw: MFW_CUSTOMER_ID } : { since },
    });
    const parsed = z.array(z.object({ hour: z.number(), n: z.number(), p95_ms: z.number().nullable() })).parse(rows);
    const by_hour = Array.from({ length: 24 }, () => 0);
    for (const r of parsed) by_hour[r.hour] = r.n;
    return { deliveries: parsed.reduce((a, r) => a + r.n, 0), by_hour, p95_ms: parsed[0]?.p95_ms ?? null };
  }

  async destinations(since: string, customerId: string): Promise<DestinationStats[]> {
    const [rows] = await this.bq.query({
      query: `SELECT tenant_id, target_system AS target,
                COUNTIF(result IN ('entregado', 'duplicado')) AS delivered,
                COUNTIF(result = 'rechazado') AS rejected,
                COUNTIF(result = 'error') AS errors,
                COUNTIF(result = 'aparcado') AS parked,
                FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%E3SZ', MAX(IF(result IN ('entregado', 'duplicado'), ts, NULL))) AS last_delivered,
                FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%E3SZ', MAX(IF(result IN ('error', 'rechazado'), ts, NULL))) AS last_error
              FROM \`${this.project}.audit.lineage\`
              WHERE ts >= TIMESTAMP(@since) AND action = 'entrega' AND target_system IS NOT NULL
                AND (customer_id = @customerId OR (customer_id IS NULL AND @customerId = @mfw))
              GROUP BY tenant_id, target_system`,
      params: { since, customerId, mfw: MFW_CUSTOMER_ID },
    });
    return z.array(z.object({
      tenant_id: z.string().nullable(), target: z.string(),
      delivered: z.number(), rejected: z.number(), errors: z.number(), parked: z.number(),
      last_delivered: z.string().nullable(), last_error: z.string().nullable(),
    })).parse(rows);
  }
}

export function createLineageStore(rt: Runtime): LineageStore {
  return rt.isLocal ? new FileLineageStore(join(rt.localDir, 'lineage.jsonl')) : new BigQueryLineageStore(rt.project);
}
