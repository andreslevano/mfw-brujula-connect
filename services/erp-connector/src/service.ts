import { randomBytes } from 'node:crypto';
import {
  contractedMasters,
  dataPayloadSchema,
  isMaster,
  ODOO_SOURCES,
  WRITEBACK_VERSION_FIELD,
  writebackPayloadSchema,
  type MasterEntity,
} from '@brujula/canonical-model';
import type { PublishedConfigReader } from '@brujula/config';
import { OdooClient, parseOdooUrl } from '@brujula/connectors';
import {
  BrujulaError,
  buildEnvelope,
  conflict,
  hashObject,
  invalid,
  lineageOf,
  maskSample,
  newTraceId,
  newUuid,
  notFound,
  refreshTenantStatus,
  secretNames,
  sha256Hex,
  UpstreamError,
  type Db,
  type Envelope,
  type ErpConnection,
  type EventBus,
  type InitialLoad,
  type LineageInput,
  type LineageStore,
  type Logger,
  type SecretStore,
  type Tenant,
  type Topic,
} from '@brujula/shared';
import { z } from 'zod';
import { MasterReader } from './reader.js';

/** Lo que el conector necesita de `systems/{id}`. El esquema completo está en `@brujula/config`. */
const sourceSystemSchema = z.object({
  type: z.string(),
  status: z.string(),
  owner: z.object({ customer_id: z.string(), tenant_id: z.string().nullable() }),
  config: z.record(z.string(), z.unknown()),
  auth: z.object({ secret_ref: z.string().nullable() }),
});

const DAY_MS = 86_400_000;
export const KEY_LIFE_DAYS = 90;
export const ROTATE_AT_DAYS = 80;
const WARN_DAYS = 10;
const PAGE = 200;
const BATCH = 50;
const LEASE_MS = 60_000;
const VALIDATION_TIMEOUT_MS = 60 * 60_000;

const iso = (ms = Date.now()): string => new Date(ms).toISOString();
const needsErp = (contracted: readonly string[]): boolean => contractedMasters(contracted).length > 0;
const isAuthError = (e: unknown): boolean => e instanceof UpstreamError && (e.httpStatus === 401 || e.httpStatus === 403);
const noticeSchema = z.looseObject({
  id: z.number().int().positive(),
  action: z.enum(['create', 'write', 'unlink']),
  tenant_id: z.string(),
});

export interface PipelineApi {
  /** Crea los mappings que falten y pide propuestas al Mapper IA para los campos `x_*`. */
  ensureMappings(tenantId: string, object: MasterEntity, samples: Record<string, unknown>): Promise<void>;
}

export interface ConnectorDeps {
  db: Db;
  bus: EventBus;
  secrets: SecretStore;
  lineage: LineageStore;
  logger: Logger;
  pipeline: PipelineApi;
  /** Conexiones publicadas: qué campos `x_*` hay que leer de un origen configurado (plan, PR 10). */
  config?: PublishedConfigReader;
  allowLocalOdoo: boolean;
  /** Espera entre comprobaciones mientras el pipeline valida la carga. */
  pollMs?: number;
}

export class ErpConnector {
  private readonly running = new Map<string, Promise<void>>();
  private stopping = false;
  constructor(private readonly d: ConnectorDeps) {}

  /** Cliente de un cliente final, del registro. La carga inicial no llega con un evento del que tomarlo. */
  private async customerOf(tenantId: string): Promise<string> {
    const t = (await this.d.db.tenant(tenantId).get()).data();
    if (!t) throw notFound('Cliente final desconocido');
    return t.customer_id;
  }

  private record(traceId: string, tenantId: string, row: Omit<LineageInput, 'component' | 'trace_id'>): Promise<void> {
    return this.d.lineage.record([{ component: 'erp-connector', trace_id: traceId, tenant_id: tenantId, ...row }]);
  }

  private async activeTenant(tenantId: string): Promise<Tenant> {
    const t = await this.d.db.activeTenant(tenantId);
    if (!t) throw notFound('El cliente');
    return t;
  }

  private async connection(tenantId: string): Promise<ErpConnection> {
    const c = (await this.d.db.erpConnection(tenantId).get()).data();
    if (!c) throw notFound('La conexión con el ERP');
    return c;
  }

  private async client(c: ErpConnection): Promise<OdooClient> {
    const apiKey = await this.d.secrets.get(c.secret_ref);
    if (!apiKey) throw new BrujulaError('missing_secret', 'La credencial del ERP no está disponible', { status: 409 });
    return new OdooClient({ url: c.odoo_url, apiKey, allowLocal: this.d.allowLocalOdoo });
  }

  // ─── Credencial del ERP ────────────────────────────────────────────────────────────────────────

  /** Comprueba acceso y permisos de lectura sobre lo contratado. */
  private async probe(odoo: OdooClient, contracted: readonly string[]): Promise<void> {
    const masters = contractedMasters(contracted);
    for (const entity of masters) {
      try {
        await odoo.searchRead(ODOO_SOURCES[entity].model, { domain: [], fields: ['id'], limit: 1 });
      } catch (e) {
        if (isAuthError(e)) throw invalid(`Odoo rechaza la credencial o le falta lectura sobre ${ODOO_SOURCES[entity].model}`);
        throw invalid(`No se pudo leer ${ODOO_SOURCES[entity].model} en ese Odoo`);
      }
    }
  }

  /**
   * Registra la credencial (flujo E). Devuelve el secreto HMAC del webhook una sola vez, para que el cliente lo
   * ponga en su módulo `brujula_connector`; después solo queda en Secret Manager.
   */
  async register(
    tenantId: string,
    input: { odoo_url: string; service_user: string; api_key: string },
    actor: string,
  ): Promise<{ webhook_secret: string; key_expires_at: string }> {
    const tenant = await this.activeTenant(tenantId);
    const odoo_url = parseOdooUrl(input.odoo_url, this.d.allowLocalOdoo);
    await this.probe(new OdooClient({ url: odoo_url, apiKey: input.api_key, allowLocal: this.d.allowLocalOdoo }), tenant.contracted);

    const webhook_secret = randomBytes(32).toString('hex');
    const labels = { tenant: tenantId };
    await this.d.secrets.set(secretNames.erpApiKey(tenantId), input.api_key, { labels });
    await this.d.secrets.set(secretNames.erpWebhook(tenantId), webhook_secret, { labels });
    const key_expires_at = iso(Date.now() + KEY_LIFE_DAYS * DAY_MS);
    await this.d.db.erpConnection(tenantId).set({
      odoo_url,
      service_user: input.service_user,
      secret_ref: secretNames.erpApiKey(tenantId),
      webhook_secret_ref: secretNames.erpWebhook(tenantId),
      key_created_at: iso(),
      key_expires_at,
      last_test_at: iso(),
      last_test_error: null,
      last_event_at: null,
      status: 'conectado',
    });
    await this.record(newTraceId(), tenantId, { action: 'credencial_erp_registrada', result: 'ok', target_system: 'erp', actor });
    if (needsErp(tenant.contracted)) await this.startInitialLoad(tenantId, actor);
    return { webhook_secret, key_expires_at };
  }

  async test(tenantId: string, actor: string): Promise<{ ok: boolean; error: string | null; latency_ms: number }> {
    const tenant = await this.activeTenant(tenantId);
    const c = await this.connection(tenantId);
    if (c.status === 'revocado') throw conflict('La conexión está revocada: hay que registrar una clave nueva');
    const start = Date.now();
    let error: string | null = null;
    try {
      await this.probe(await this.client(c), tenant.contracted);
    } catch (e) {
      if (!(e instanceof BrujulaError)) throw e;
      error = e.message;
    }
    await this.d.db.erpConnection(tenantId).update({ last_test_at: iso(), last_test_error: error, status: error ? 'error' : 'conectado' });
    await this.record(newTraceId(), tenantId, { action: 'conexion_erp_probada', result: error ? 'error' : 'ok', target_system: 'erp', actor });
    return { ok: error === null, error, latency_ms: Date.now() - start };
  }

  /** Rota la clave: con la que aporta el cliente o, si no hay, generando una nueva en su Odoo. */
  async rotate(tenantId: string, actor: string, newKey?: string): Promise<{ key_expires_at: string }> {
    const tenant = await this.activeTenant(tenantId);
    const c = await this.connection(tenantId);
    if (c.status === 'revocado') throw conflict('La conexión está revocada: hay que registrar una clave nueva');
    const oldKey = await this.d.secrets.get(c.secret_ref);
    const expires = new Date(Date.now() + KEY_LIFE_DAYS * DAY_MS);
    let key = newKey;
    if (!key) {
      if (!oldKey) throw conflict('No hay clave actual con la que generar otra');
      try {
        key = await (await this.client(c)).generateApiKey(oldKey, expires);
      } catch {
        throw conflict('El Odoo del cliente no permite generar claves por API: hay que aportar una clave nueva');
      }
    }
    const fresh = new OdooClient({ url: c.odoo_url, apiKey: key, allowLocal: this.d.allowLocalOdoo });
    await this.probe(fresh, tenant.contracted);
    await this.d.secrets.set(c.secret_ref, key, { labels: { tenant: tenantId } });
    await this.d.db.erpConnection(tenantId).update({
      key_created_at: iso(), key_expires_at: expires.toISOString(), status: 'conectado', last_test_at: iso(), last_test_error: null,
    });
    // La clave vieja se revoca al final: si falla, caduca sola a los 90 días.
    if (oldKey && !newKey) {
      await fresh.revokeApiKey(oldKey).catch((err: unknown) => this.d.logger.warn({ err, tenant_id: tenantId }, 'clave anterior sin revocar'));
    }
    await this.record(newTraceId(), tenantId, { action: 'credencial_erp_rotada', result: 'ok', target_system: 'erp', actor });
    // Con la conexión caída pudo perderse algún aviso: se relee todo. Lo que no cambió no se reenvía.
    if (c.status === 'error' && needsErp(tenant.contracted)) await this.startInitialLoad(tenantId, actor);
    return { key_expires_at: expires.toISOString() };
  }

  /** Desactiva la credencial y el webhook. Lo pide el cliente desde el portal o el proceso de baja. Idempotente. */
  async disable(tenantId: string, actor: string, traceId: string): Promise<void> {
    await this.d.secrets.disable(secretNames.erpApiKey(tenantId));
    await this.d.secrets.disable(secretNames.erpWebhook(tenantId));
    const ref = this.d.db.erpConnection(tenantId);
    if ((await ref.get()).exists) await ref.update({ status: 'revocado' });
    await this.record(traceId, tenantId, { action: 'credencial_erp_revocada', result: 'ok', target_system: 'erp', actor });
  }

  /** Job diario: rota a los 80 días y avisa si a una clave le quedan menos de 10. */
  async rotateDue(now = Date.now()): Promise<{ rotated: string[]; failed: string[] }> {
    const rotated: string[] = [];
    const failed: string[] = [];
    for (const t of (await this.d.db.tenants.where('status', 'not-in', ['baja_en_curso', 'baja_completada']).get()).docs) {
      const c = (await this.d.db.erpConnection(t.id).get()).data();
      if (!c || c.status === 'revocado') continue;
      if (now - Date.parse(c.key_created_at) >= ROTATE_AT_DAYS * DAY_MS) {
        try {
          await this.rotate(t.id, 'sistema');
          rotated.push(t.id);
          continue;
        } catch (err) {
          failed.push(t.id);
          this.d.logger.error({ err, tenant_id: t.id }, 'rotación automática fallida');
        }
      }
      const daysLeft = Math.floor((Date.parse(c.key_expires_at) - now) / DAY_MS);
      if (daysLeft < WARN_DAYS) {
        this.d.logger.error({ alert: 'erp_key_expiring', tenant_id: t.id, days_left: daysLeft }, 'clave de ERP a punto de caducar');
      }
    }
    return { rotated, failed };
  }

  // ─── Lectura tras aviso (flujo B) ──────────────────────────────────────────────────────────────

  async handleNotice(event: Envelope, payload: unknown): Promise<void> {
    const notice = noticeSchema.parse(payload);
    const base = { component: 'erp-connector' as const, ...lineageOf(event), target_system: 'erp' };
    const discard = (result: string): Promise<void> => this.d.lineage.record([{ ...base, action: 'lectura_erp', result }]);

    if (!isMaster(event.object)) throw invalid('Objeto no admitido');
    const entity = event.object;
    if (notice.tenant_id !== event.tenant_id) throw invalid('El tenant del aviso no coincide con el del sobre');
    const tenant = await this.d.db.activeTenant(event.tenant_id);
    if (!tenant) return discard('cliente_no_activo');
    // Un origen configurado (plan, PR 7) se lee con su propia credencial; el resto, con la conexión ERP de la v1.
    const c = event.source_id ? null : (await this.d.db.erpConnection(event.tenant_id).get()).data();
    if (!event.source_id && (!c || c.status === 'revocado')) return discard('conexion_revocada');
    const source = event.source_id ? await this.sourceClient(event.source_id, event) : null;
    if (source && 'discard' in source) return discard(source.discard);
    if (!contractedMasters(tenant.contracted).includes(entity)) return discard('sin_destino');
    // TODO(brujula): el contrato 7.2 no tiene operación de borrado; falta decidir con Avocat y Norte qué hacer.
    if (notice.action === 'unlink') return discard('borrado_en_erp');

    if (event.origin === 'brujula') {
      const own = (await this.d.db.writebackState(event.tenant_id, ODOO_SOURCES[entity].model, notice.id).get()).data();
      if (own) return discard('eco_descartado');
    }

    const reader = new MasterReader(source ? source.odoo : await this.client(c as ErpConnection));
    let records;
    try {
      records = await reader.byIds(entity, [notice.id], await this.extraFields(event.tenant_id, entity, event.source_id));
    } catch (err) {
      if (!source && isAuthError(err)) await this.markBroken(event.tenant_id, err);
      throw err;
    }
    if (!source) await this.d.db.erpConnection(event.tenant_id).update({ last_event_at: iso() });
    const record = records[0];
    if (!record) return discard('no_aplica');

    await this.d.bus.publish(
      `data.${entity}` as Topic,
      buildEnvelope({
        event_type: `data.${entity}.changed`,
        customer_id: event.customer_id,
        tenant_id: event.tenant_id,
        object: entity,
        object_key: record.key,
        version: record.version,
        origin: 'erp',
        occurred_at: event.occurred_at,
        received_at: event.received_at,
        trace_id: event.trace_id,
        ...(event.source_id ? { source_id: event.source_id } : {}),
        payload: dataPayloadSchema.parse({ credential_tenant_id: event.tenant_id, load: null, records: [record] }),
      }),
    );
    await this.d.lineage.record([
      { ...base, object_key: record.key, action: 'lectura_erp', result: 'ok', http_status: 200, payload_sha256: hashObject(record.raw) },
    ]);
  }

  /**
   * Cliente de Odoo de un origen configurado. El sistema tiene que seguir activo y ser del mismo cliente y cliente
   * final que el evento: si no, el aviso se descarta (y queda en el lineage), sin leer nada.
   */
  private async sourceClient(id: string, event: { customer_id: string; tenant_id: string }): Promise<{ odoo: OdooClient } | { discard: string }> {
    const parsed = sourceSystemSchema.safeParse((await this.d.db.fs.collection('systems').doc(id).get()).data());
    if (!parsed.success || parsed.data.status !== 'activo') return { discard: 'sistema_no_activo' };
    const sys = parsed.data;
    if (sys.owner.customer_id !== event.customer_id || sys.owner.tenant_id !== event.tenant_id) return { discard: 'sistema_ajeno' };
    if (sys.type !== 'odoo-19') return { discard: 'tipo_no_admitido' };
    const apiKey = sys.auth.secret_ref ? await this.d.secrets.get(sys.auth.secret_ref) : null;
    if (!apiKey) return { discard: 'sin_credencial' };
    return { odoo: new OdooClient({ url: z.string().parse(sys.config.url), apiKey, allowLocal: this.d.allowLocalOdoo }) };
  }

  private async markBroken(tenantId: string, err: unknown): Promise<void> {
    await this.d.db.erpConnection(tenantId).update({ status: 'error', last_test_error: 'Odoo rechaza la credencial' });
    this.d.logger.error({ err, alert: 'erp_connection_error', tenant_id: tenantId }, 'el ERP rechaza la credencial');
  }

  /**
   * Registros de muestra de un origen configurado, para proponer el mapping y simular una conexión (plan, PR 10).
   * El sistema tiene que ser del cliente y cliente final que pide. `samples` lleva los `x_*` propios del cliente con su
   * ejemplo ya enmascarado, que es lo único que puede llegar a la IA; `records` son los registros tal como los leería
   * un aviso, con esos `x_*`, y solo sirven para simular: no se guardan.
   */
  async sampleFromSource(
    systemId: string,
    owner: { customer_id: string; tenant_id: string },
    entity: MasterEntity,
    limit: number,
  ): Promise<{ samples: Record<string, unknown>; records: Awaited<ReturnType<MasterReader['byIds']>> }> {
    const source = await this.sourceClient(systemId, owner);
    if ('discard' in source) {
      if (source.discard === 'sistema_no_activo' || source.discard === 'sistema_ajeno') throw notFound('El sistema');
      throw conflict(source.discard === 'sin_credencial' ? 'Guarda antes la clave del origen.' : 'Este origen no admite muestras.');
    }
    const reader = new MasterReader(source.odoo);
    const sample = await reader.fieldSample(entity);
    const own = Object.entries(sample).filter(([k]) => /^x_[a-z0-9_]{1,80}$/.test(k) && !k.startsWith('x_brujula_'));
    const { records } = await reader.page(entity, 0, limit, own.map(([k]) => k));
    return { samples: Object.fromEntries(own.map(([k, v]) => [k, maskSample(v)])), records };
  }

  /**
   * Registros de un cliente final leídos con su conexión ERP de la v1, para comprobar la paridad con una conexión
   * (plan, PR 8). Con todos sus campos propios (`x_*`): cada ruta usa los que tenga aprobados. No se guardan.
   */
  async sampleFromErp(tenantId: string, customerId: string, entity: MasterEntity, limit: number): Promise<{ records: Awaited<ReturnType<MasterReader['byIds']>> }> {
    const tenant = await this.d.db.activeTenant(tenantId);
    if (!tenant || tenant.customer_id !== customerId) throw notFound('El cliente final');
    const c = (await this.d.db.erpConnection(tenantId).get()).data();
    if (!c || c.status === 'revocado') throw conflict('Este cliente final no tiene conexión ERP activa');
    const reader = new MasterReader(await this.client(c));
    const own = Object.keys(await reader.fieldSample(entity)).filter((k) => /^x_[a-z0-9_]{1,80}$/.test(k) && !k.startsWith('x_brujula_'));
    return { records: (await reader.page(entity, 0, limit, own)).records };
  }

  /**
   * Campos `x_*` con mapping aprobado en algún producto. Para un origen configurado, los que aprueban sus conexiones
   * publicadas, que son las que deciden qué se entrega.
   */
  private async extraFields(tenantId: string, entity: MasterEntity, sourceId?: string): Promise<string[]> {
    if (sourceId) {
      const published = (await this.d.config?.forTenant(tenantId)) ?? [];
      return [
        ...new Set(
          published
            .filter((c) => c.source_system_id === sourceId)
            .flatMap((c) => c.spec.targets.flatMap((t) => t.objects.filter((o) => o.entity === entity).flatMap((o) => o.mapping)))
            .filter((m) => m.status === 'aprobado' && m.source.startsWith('x_') && !m.source.startsWith('x_brujula_'))
            .map((m) => m.source),
        ),
      ];
    }
    // Un cliente final de la v1 que va por una conexión lee también lo que esa conexión aprueba (plan, PR 8).
    const routing = (await this.d.db.tenant(tenantId).get()).data()?.routing ?? null;
    const viaConnection = routing
      ? ((await this.d.config?.forTenant(tenantId)) ?? [])
        .filter((c) => c.connection_id === routing.connection_id)
        .flatMap((c) => c.spec.targets.flatMap((t) => t.objects.filter((o) => o.entity === entity).flatMap((o) => o.mapping)))
        .filter((m) => m.status === 'aprobado' && m.source.startsWith('x_') && !m.source.startsWith('x_brujula_'))
        .map((m) => m.source)
      : [];
    const docs = await this.d.db.mappings.where('tenant_id', '==', tenantId).where('object', '==', entity).get();
    return [
      ...viaConnection,
      ...new Set(
        docs.docs.flatMap((m) =>
          m.data().fields.filter((f) => f.status === 'aprobado' && f.source.startsWith('x_')).map((f) => f.source),
        ),
      ),
    ];
  }

  // ─── Escritura de resultados (flujo C) ─────────────────────────────────────────────────────────

  async handleWriteback(event: Envelope, payload: unknown): Promise<void> {
    const w = writebackPayloadSchema.parse(payload);
    if (w.credential_tenant_id !== event.tenant_id) throw invalid('El tenant no coincide con la credencial de origen');
    const base = { component: 'erp-connector' as const, ...lineageOf(event), target_system: 'erp', action: 'escritura_erp' };
    const c = (await this.d.db.erpConnection(event.tenant_id).get()).data();
    if (!(await this.d.db.activeTenant(event.tenant_id)) || !c || c.status === 'revocado') {
      return this.d.lineage.record([{ ...base, result: 'conexion_revocada' }]);
    }
    const odoo = await this.client(c);
    try {
      const id = w.source_id ?? (await odoo.searchRead(w.model, { domain: [['default_code', '=', w.key]], fields: ['id'], limit: 1 }))[0]?.id;
      if (!id) return await this.d.lineage.record([{ ...base, result: 'registro_no_encontrado' }]);

      const ref = this.d.db.writebackState(event.tenant_id, w.model, id);
      const last = (await ref.get()).data();
      const sha = hashObject(w.vals);
      if (last && (event.version < last.version || (event.version === last.version && last.sha === sha))) {
        return await this.d.lineage.record([{ ...base, result: 'descartado' }]);
      }
      // Se guarda antes de escribir: el eco puede llegar antes de que Odoo responda.
      const state = { customer_id: event.customer_id, tenant_id: event.tenant_id, model: w.model, record_id: id, version: event.version, updated_at: iso() };
      await ref.set({ ...state, sha: '' });
      await odoo.write(w.model, id, { ...w.vals, [WRITEBACK_VERSION_FIELD]: event.version });
      await ref.set({ ...state, sha });
      await this.d.lineage.record(
        Object.keys(w.vals).map((f) => ({ ...base, result: 'ok', target_field: f, http_status: 200, payload_sha256: sha })),
      );
    } catch (err) {
      if (isAuthError(err)) await this.markBroken(event.tenant_id, err);
      throw err;
    }
  }

  // ─── Carga inicial (flujo E) ───────────────────────────────────────────────────────────────────

  /** Crea una ejecución, o devuelve la que ya está en marcha, y la procesa en segundo plano. */
  async startInitialLoad(tenantId: string, actor: string): Promise<{ run_id: string }> {
    const tenant = await this.activeTenant(tenantId);
    const c = await this.connection(tenantId);
    if (c.status !== 'conectado') throw conflict('El ERP no está conectado');
    const objects = contractedMasters(tenant.contracted);
    if (!objects.length) throw conflict('Ninguna solución contratada recibe maestros del ERP');
    const { db } = this.d;
    const runId = `run_${Date.now()}`;
    const active = await db.fs.runTransaction(async (tx) => {
      const open = await tx.get(db.initialLoads(tenantId).where('status', 'in', ['en_curso', 'validando']));
      // Si el contrato creció a mitad de una carga, hace falta otra: la actual se cierra.
      const same = open.docs.find((d) => objects.every((o) => d.data().objects.includes(o)));
      if (same) return same.id;
      open.docs.forEach((d) => tx.update(d.ref, { status: 'fallida', error: 'Sustituida por otra carga', finished_at: iso() }));
      tx.set(db.initialLoads(tenantId).doc(runId), {
        objects,
        cursor_by_object: Object.fromEntries(objects.map((o) => [o, { last_id: 0, done: false }])),
        counts: { read: 0, valid: 0, quarantined: 0, parked: 0, discarded: 0 },
        causes: {},
        status: 'en_curso',
        report: null,
        error: null,
        lease_until: null,
        lease_owner: null,
        started_at: iso(),
        finished_at: null,
      });
      return null;
    });
    if (!active) await this.record(newTraceId(), tenantId, { action: 'carga_inicial_iniciada', result: 'ok', actor });
    this.runInBackground(tenantId, active ?? runId);
    return { run_id: active ?? runId };
  }

  private runInBackground(tenantId: string, runId: string): void {
    const key = `${tenantId}/${runId}`;
    if (this.running.has(key)) return;
    const p = this.runLoad(tenantId, runId)
      .catch((err: unknown) => this.d.logger.error({ err, tenant_id: tenantId, run_id: runId }, 'carga inicial interrumpida; se retomará desde el cursor'))
      .finally(() => this.running.delete(key));
    this.running.set(key, p);
  }

  /** Apagado: las cargas paran en la página actual y sueltan la reserva; otra instancia sigue desde el cursor. */
  async stop(): Promise<void> {
    this.stopping = true;
    await Promise.all(this.running.values());
  }

  /** Job: retoma las cargas cuyo proceso murió (la reserva caducó). */
  async resumeLoads(): Promise<{ resumed: number }> {
    let resumed = 0;
    for (const t of (await this.d.db.tenants.where('status', 'not-in', ['baja_en_curso', 'baja_completada']).get()).docs) {
      const open = await this.d.db.initialLoads(t.id).where('status', 'in', ['en_curso', 'validando']).get();
      for (const run of open.docs) {
        const lease = run.data().lease_until;
        if (lease && Date.parse(lease) > Date.now()) continue;
        this.runInBackground(t.id, run.id);
        resumed++;
      }
    }
    return { resumed };
  }

  private async runLoad(tenantId: string, runId: string): Promise<void> {
    const { db } = this.d;
    const ref = db.initialLoads(tenantId).doc(runId);
    const owner = newUuid();
    const run = await db.fs.runTransaction(async (tx) => {
      const cur = (await tx.get(ref)).data();
      if (!cur || (cur.status !== 'en_curso' && cur.status !== 'validando')) return null;
      if (cur.lease_until && Date.parse(cur.lease_until) > Date.now()) return null;
      tx.update(ref, { lease_until: iso(Date.now() + LEASE_MS), lease_owner: owner });
      return cur;
    });
    if (!run) return;
    try {
      if (run.status === 'en_curso') await this.readAll(tenantId, runId, owner, run);
      await this.waitForValidation(tenantId, runId, owner);
    } catch (err) {
      await this.releaseLease(tenantId, runId, owner);
      if (isAuthError(err)) await this.markBroken(tenantId, err);
      throw err;
    }
  }

  /** Solo sigue quien tiene la reserva: evita dos procesos leyendo la misma carga. */
  private async updateOwned(tenantId: string, runId: string, owner: string, patch: Partial<InitialLoad>, batches: { id: string; read: number }[] = []): Promise<void> {
    if (this.stopping) throw new BrujulaError('stopping', 'El servicio se está apagando', { retryable: true });
    const { db } = this.d;
    const ref = db.initialLoads(tenantId).doc(runId);
    await db.fs.runTransaction(async (tx) => {
      const cur = (await tx.get(ref)).data();
      if (!cur || cur.lease_owner !== owner || cur.status === 'fallida') throw conflict('Otro proceso ha tomado la carga');
      tx.update(ref, { lease_until: iso(Date.now() + LEASE_MS), ...patch });
      for (const b of batches) tx.set(db.loadBatches(tenantId, runId).doc(b.id), { committed: true, read: b.read } as never, { merge: true });
    });
  }

  private async releaseLease(tenantId: string, runId: string, owner: string): Promise<void> {
    const { db } = this.d;
    const ref = db.initialLoads(tenantId).doc(runId);
    await db.fs.runTransaction(async (tx) => {
      if ((await tx.get(ref)).data()?.lease_owner === owner) tx.update(ref, { lease_until: null, lease_owner: null });
    });
  }

  private async readAll(tenantId: string, runId: string, owner: string, run: InitialLoad): Promise<void> {
    const customerId = await this.customerOf(tenantId);
    const c = await this.connection(tenantId);
    const reader = new MasterReader(await this.client(c));
    const cursor = structuredClone(run.cursor_by_object);
    let read = run.counts.read;

    for (const entity of run.objects.filter(isMaster)) {
      const pos = cursor[entity] ?? { last_id: 0, done: false };
      if (pos.done) continue;
      const sample = await reader.sample(entity);
      await this.d.pipeline.ensureMappings(
        tenantId,
        entity,
        // Al Mapper IA solo llegan nombres de campo y valores enmascarados (regla 10).
        Object.fromEntries(Object.entries(sample ?? {}).filter(([k]) => k.startsWith('x_') && !k.startsWith('x_brujula_')).map(([k, v]) => [k, maskSample(v)])),
      );
      const extra = await this.extraFields(tenantId, entity);

      while (!pos.done) {
        const page = await reader.page(entity, pos.last_id, PAGE, extra);
        const batches: { id: string; read: number }[] = [];
        for (let i = 0; i < page.records.length; i += BATCH) {
          const records = page.records.slice(i, i + BATCH);
          const id = `${entity}-${records[0]?.source_id ?? 0}`;
          await this.d.bus.publish(
            `data.${entity}` as Topic,
            buildEnvelope({
              // Mismo id si la página se repite tras un corte: el pipeline la reconoce como duplicada.
              event_id: `evt_${sha256Hex(`${tenantId}/${runId}/${id}/${records.length}`).slice(0, 32)}`,
              event_type: `data.${entity}.snapshot`,
              customer_id: customerId,
              tenant_id: tenantId,
              object: entity,
              object_key: `${runId}/${id}`,
              version: Math.max(...records.map((r) => r.version)),
              origin: 'erp',
              payload: dataPayloadSchema.parse({ credential_tenant_id: tenantId, load: { run_id: runId, batch_id: id }, records }),
            }),
          );
          batches.push({ id, read: records.length });
        }
        pos.last_id = page.lastId;
        pos.done = page.done;
        cursor[entity] = pos;
        read += page.records.length;
        await this.updateOwned(tenantId, runId, owner, { cursor_by_object: cursor, 'counts.read': read } as Partial<InitialLoad>, batches);
      }
    }
    await this.updateOwned(tenantId, runId, owner, { status: 'validando' });
  }

  /** Espera a que el pipeline procese todos los lotes y cierra con el informe de calidad. */
  private async waitForValidation(tenantId: string, runId: string, owner: string): Promise<void> {
    const { db } = this.d;
    const started = Date.now();
    for (;;) {
      const committed = db.loadBatches(tenantId, runId).where('committed', '==', true);
      const [total, processed] = await Promise.all([
        committed.count().get(),
        committed.where('processed', '==', true).count().get(),
      ]);
      const finished = total.data().count === processed.data().count;
      const expired = Date.now() - started > VALIDATION_TIMEOUT_MS;
      if (!finished && !expired) {
        await this.updateOwned(tenantId, runId, owner, {});
        await new Promise((r) => setTimeout(r, this.d.pollMs ?? 2_000));
        continue;
      }
      const docs = (await committed.get()).docs.map((d) => d.data());
      const sum = (k: 'read' | 'valid' | 'quarantined' | 'parked' | 'discarded'): number => docs.reduce((a, b) => a + b[k], 0);
      const counts = { read: sum('read'), valid: sum('valid'), quarantined: sum('quarantined'), parked: sum('parked'), discarded: sum('discarded') };
      const causes: Record<string, number> = {};
      for (const b of docs) for (const [k, n] of Object.entries(b.causes)) causes[k] = (causes[k] ?? 0) + n;

      if (finished) {
        const main_causes = Object.entries(causes).map(([cause, count]) => ({ cause, count })).sort((a, b) => b.count - a.count).slice(0, 5);
        const quality_pct = counts.read ? Math.floor(((counts.read - counts.quarantined) / counts.read) * 1000) / 10 : 100;
        await this.updateOwned(tenantId, runId, owner, {
          counts, causes, status: 'completada', report: { quality_pct, main_causes }, finished_at: iso(), lease_until: null,
        });
        await this.record(newTraceId(), tenantId, { action: 'carga_inicial_completada', result: 'ok' });
        await refreshTenantStatus(db, tenantId, needsErp);
        return;
      }
      await this.updateOwned(tenantId, runId, owner, {
        counts, causes, status: 'fallida', error: 'Hay lotes sin procesar: revisa la DLQ', finished_at: iso(), lease_until: null,
      });
      this.d.logger.error({ alert: 'erp_connection_error', tenant_id: tenantId, run_id: runId }, 'carga inicial sin validar tras 1 h');
      return;
    }
  }
}
