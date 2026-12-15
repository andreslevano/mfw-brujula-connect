import Fastify, { type FastifyInstance } from 'fastify';
import { signedHeaders } from '@brujula/shared';

type Rec = Record<string, unknown> & { id: number; write_date: string };
interface Webhook {
  url: string;
  secret: string;
}
interface Database {
  apiKeys: Set<string>;
  models: Map<string, Map<number, Rec>>;
  webhook: Webhook | null;
  /** Modelos cuyos cambios se avisan, como hace `brujula_connector`. */
  watched: Set<string>;
}

const WATCHED = ['product.product', 'res.partner', 'mrp.bom', 'stock.warehouse'];
const odooNow = (): string => new Date().toISOString().slice(0, 19).replace('T', ' ');

/**
 * Odoo 19 falso: API JSON-2 (`/json/2/{modelo}/{método}`) y avisos firmados como los de `brujula_connector`.
 * Aloja varias bases, una por ruta: `http://127.0.0.1:4202/{base}`.
 */
export class FakeOdoo {
  readonly app: FastifyInstance = Fastify({ bodyLimit: 20 * 1024 * 1024, routerOptions: { maxParamLength: 300 } });
  private readonly dbs = new Map<string, Database>();
  private nextKey = 1;
  /** Para tests: número de llamadas por `modelo/método` y último estado de los avisos enviados. */
  readonly calls = new Map<string, number>();
  readonly notices: { db: string; body: Record<string, unknown>; status: number }[] = [];
  down = false;
  allowKeyGeneration = true;
  /** Para tests: se llama antes de atender cada petición. */
  onCall: ((call: string, count: number) => void) | null = null;

  constructor() {
    this.app.post<{ Params: { db: string; model: string; method: string } }>('/:db/json/2/:model/:method', async (req, reply) => {
      if (this.down) return reply.code(503).send({ message: 'caído' });
      const { db: name, model, method } = req.params;
      const db = this.dbs.get(name);
      const key = /^bearer (.+)$/i.exec(req.headers.authorization ?? '')?.[1];
      if (!db || !key || !db.apiKeys.has(key)) return reply.code(401).send({ message: 'Invalid apikey' });
      const count = (this.calls.get(`${model}/${method}`) ?? 0) + 1;
      this.calls.set(`${model}/${method}`, count);
      this.onCall?.(`${model}/${method}`, count);
      if (this.down) return reply.code(503).send({ message: 'caído' });
      const args = (req.body ?? {}) as Record<string, unknown>;

      if (model === 'res.users.apikeys') {
        if (!this.allowKeyGeneration) return reply.code(422).send({ message: 'Programmatic API keys are not enabled' });
        if (method === 'generate') {
          const fresh = `test-only-key-${this.nextKey++}-${name}`;
          db.apiKeys.add(fresh);
          return JSON.stringify(fresh);
        }
        db.apiKeys.delete(String(args.key));
        return reply.type('application/json').send('true');
      }
      const table = db.models.get(model) ?? new Map<number, Rec>();
      const pick = (r: Rec, fields?: string[]): Record<string, unknown> =>
        fields?.length ? { id: r.id, ...Object.fromEntries(fields.map((f) => [f, r[f] ?? false])) } : r;

      if (method === 'search_read') {
        const domain = (args.domain ?? []) as [string, string, unknown][];
        return [...table.values()]
          .filter((r) => domain.every((d) => matches(r, d)))
          .sort((a, b) => a.id - b.id)
          .slice(0, Number(args.limit ?? 80))
          .map((r) => pick(r, args.fields as string[]));
      }
      if (method === 'read') {
        return (args.ids as number[]).flatMap((id) => (table.has(id) ? [pick(table.get(id) as Rec, args.fields as string[])] : []));
      }
      if (method === 'write') {
        for (const id of args.ids as number[]) await this.save(name, model, { ...(args.vals as object), id });
        return reply.type('application/json').send('true');
      }
      return reply.code(404).send({ message: 'método no encontrado' });
    });

    // Solo desarrollo: cambia un registro como lo haría un usuario de Odoo, con su aviso firmado.
    this.app.post<{ Params: { db: string; model: string; id: string } }>('/:db/_dev/:model/:id', async (req) =>
      this.save(req.params.db, req.params.model, { ...(req.body as object), id: Number(req.params.id) }),
    );
    // Solo desarrollo: pone URL y secreto del webhook, como se haría en los ajustes de `brujula_connector`.
    this.app.put<{ Params: { db: string }; Body: Webhook }>('/:db/_dev/webhook', async (req) => {
      this.setWebhook(req.params.db, { url: req.body.url, secret: req.body.secret });
      return { ok: true };
    });
    this.app.get<{ Params: { db: string; model: string } }>('/:db/_dev/:model', async (req) =>
      [...(this.dbs.get(req.params.db)?.models.get(req.params.model)?.values() ?? [])].slice(0, 500),
    );
  }

  createDb(name: string, apiKey: string): void {
    this.dbs.set(name, { apiKeys: new Set([apiKey]), models: new Map(), webhook: null, watched: new Set(WATCHED) });
  }
  setWebhook(db: string, webhook: Webhook): void {
    this.db(db).webhook = webhook;
  }
  revokeKey(db: string, key: string): void {
    this.db(db).apiKeys.delete(key);
  }
  get(db: string, model: string, id: number): Rec | undefined {
    return this.db(db).models.get(model)?.get(id);
  }
  /** Inserta sin avisar: datos que ya existían antes de conectar Brújula. */
  load(db: string, model: string, records: ({ id: number } & Record<string, unknown>)[]): void {
    const table = this.table(db, model);
    for (const r of records) table.set(r.id, { write_date: '2026-11-01 08:00:00', ...r } as Rec);
  }
  /** Crea o modifica un registro y envía el aviso mínimo firmado. Devuelve el estado HTTP del aviso. */
  async save(db: string, model: string, values: { id: number } & Record<string, unknown>): Promise<{ status: number | null }> {
    const table = this.table(db, model);
    const prev = table.get(values.id);
    const rec = { ...prev, write_date: odooNow(), ...values } as Rec;
    table.set(values.id, rec);
    const changed = Object.keys(values).filter((k) => k !== 'id' && k !== 'write_date');
    const own = prev !== undefined && changed.length > 0 && changed.every((k) => k.startsWith('x_brujula_') && !['x_brujula_cliente', 'x_brujula_soluciones'].includes(k));
    return this.notify(db, { model, id: values.id, write_date: rec.write_date, action: prev ? 'write' : 'create', ...(own ? { origin: 'brujula' } : {}) });
  }
  async notify(dbName: string, body: Record<string, unknown>): Promise<{ status: number | null }> {
    const db = this.db(dbName);
    if (!db.webhook || !db.watched.has(String(body.model))) return { status: null };
    const raw = JSON.stringify(body);
    const status = await fetch(db.webhook.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...signedHeaders(db.webhook.secret, raw) },
      body: raw,
    }).then((r) => r.status, () => 0);
    this.notices.push({ db: dbName, body, status });
    return { status };
  }

  private db(name: string): Database {
    const db = this.dbs.get(name);
    if (!db) throw new Error(`No existe la base ${name}`);
    return db;
  }
  private table(db: string, model: string): Map<number, Rec> {
    const models = this.db(db).models;
    let table = models.get(model);
    if (!table) models.set(model, (table = new Map()));
    return table;
  }
}

function matches(r: Rec, [field, op, value]: [string, string, unknown]): boolean {
  const v = r[field] ?? false;
  switch (op) {
    case '=': return v === value;
    case '!=': return v !== value;
    case '>': return Number(v) > Number(value);
    case '>=': return Number(v) >= Number(value);
    case '<': return Number(v) < Number(value);
    case 'in': return (value as unknown[]).includes(v);
    default: throw new Error(`Operador no soportado: ${op}`);
  }
}
