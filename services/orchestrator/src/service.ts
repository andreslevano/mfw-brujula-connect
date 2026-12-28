import { contractedMasters, RULES } from '@brujula/canonical-model';
import type { OdooClient, ProvisioningAdapter } from '@brujula/connectors';
import {
  assertTransition,
  BrujulaError,
  canTransition,
  conflict,
  docId,
  errorMessage,
  isApiProduct,
  lineageOf,
  notFound,
  PRODUCT_LABEL,
  refreshTenantStatus,
  reserveIdentity,
  RETRY_WINDOW_MS,
  retryDelayMs,
  slugify,
  type ApiProduct,
  type Db,
  type Envelope,
  type LineageInput,
  type LineageStore,
  type Logger,
  type PayloadStore,
  type Product,
  type Provisioning,
  type ProvisionState,
  type Tenant,
} from '@brujula/shared';
import type { IdentityService } from './identity.js';
import { readPartner, validatePartner, type Partner } from './partner.js';
import type { WorkflowLauncher, WorkflowSteps } from './workflows.js';

const DAY_MS = 86_400_000;
/** Un intento que no termina en este plazo se da por muerto y se puede retomar. */
const STUCK_MS = 5 * 60_000;
const REVOKE_TARGET_MS = 15 * 60_000;
const RETENTION_DAYS = 30;

export interface ErpConnectorApi {
  disable(tenantId: string, traceId: string): Promise<void>;
  startInitialLoad(tenantId: string): Promise<void>;
}

export interface OrchestratorDeps {
  db: Db;
  payloads: PayloadStore;
  lineage: LineageStore;
  logger: Logger;
  odooMfw: () => Promise<OdooClient>;
  adapters: Record<ApiProduct, ProvisioningAdapter>;
  identity: IdentityService;
  erp: ErpConnectorApi;
}

const needsErp = (contracted: readonly string[]): boolean => contractedMasters(contracted).length > 0;
const iso = (ms = Date.now()): string => new Date(ms).toISOString();
const LEAVABLE: readonly ProvisionState[] = [
  'pendiente', 'en_curso', 'activo', 'error', 'reintentando', 'fallido', 'pendiente_manual',
];

export class Orchestrator implements WorkflowSteps {
  private launcher: WorkflowLauncher | null = null;
  constructor(private readonly d: OrchestratorDeps) {}

  useLauncher(l: WorkflowLauncher): void {
    this.launcher = l;
  }

  private record(traceId: string, tenantId: string | null, row: Omit<LineageInput, 'component' | 'trace_id'>): Promise<void> {
    return this.d.lineage.record([{ component: 'orchestrator', trace_id: traceId, tenant_id: tenantId, object: 'cliente', ...row }]);
  }

  /** Flujo A y D: lee el cliente en Odoo MFW y lanza el workflow con la diferencia contratado − activo. */
  async handleClientEvent(event: Envelope, partnerId: number): Promise<void> {
    const launcher = this.launcher;
    if (!launcher) throw new Error('Falta el lanzador de workflows');
    const partner = await readPartner(await this.d.odooMfw(), partnerId);
    const found = await this.d.db.tenants.where('odoo_mfw_partner_id', '==', partnerId).limit(1).get();
    const existing = found.docs[0];
    // Los ids de partner de Odoo MFW son del cliente del aviso: un cliente final de otro cliente no se toca nunca.
    if (existing && existing.data().customer_id !== event.customer_id) {
      this.d.logger.error({ alert: 'security_event', code: 'cliente_ajeno', tenant_id: existing.id, customer_id: event.customer_id }, 'aviso de control para un cliente final de otro cliente');
      return;
    }
    const leaving = !partner || !partner.isClient || partner.contracted.length === 0;

    if (leaving) {
      if (!existing) return;
      const revoke = await this.beginLeaving(existing.id);
      await this.d.lineage.record([
        { component: 'orchestrator', action: 'baja_solicitada', result: 'ok', ...lineageOf(event), tenant_id: existing.id },
      ]);
      await launcher.baja({ tenant_id: existing.id, revoke, trace_id: event.trace_id });
      return;
    }

    if (partner.unknownSolutions.length) {
      this.d.logger.warn({ partner_id: partnerId, soluciones: partner.unknownSolutions }, 'soluciones desconocidas en Odoo MFW');
    }
    const tenantId = existing?.id ?? (await this.newTenantId(partner));
    const findings = validatePartner(partner, tenantId);
    const quarantineRef = this.d.db.quarantine.doc(docId('cliente', partnerId));
    if (findings[0]) {
      const f = findings[0];
      const now = iso();
      await quarantineRef.set({
        customer_id: event.customer_id,
        tenant_id: tenantId,
        object: 'cliente',
        object_key: String(partnerId),
        product: null,
        rule_id: f.rule,
        message: f.message,
        payload_ref: await this.d.payloads.put(tenantId, event.event_id, partner),
        event: null,
        ai_suggestion: null,
        cause_group: RULES[f.rule].cause,
        status: 'abierta',
        created_at: now,
        updated_at: now,
        resolved_by: null,
      });
      await this.record(event.trace_id, tenantId, {
        action: 'qaqc', result: 'cuarentena', event_id: event.event_id, customer_id: event.customer_id, object_key: String(partnerId), source_field: f.field,
      });
      return;
    }
    const open = await quarantineRef.get();
    if (open.data()?.status === 'abierta') await quarantineRef.update({ status: 'resuelta', resolved_by: 'sistema', updated_at: iso() });

    const diff = await this.saveContract(event.customer_id, tenantId, partner);
    // Con el cliente del evento: el registro puede tener aún en caché que este cliente final no existía.
    if (!existing) await this.record(event.trace_id, tenantId, { action: 'tenant_creado', result: 'ok', event_id: event.event_id, customer_id: event.customer_id });
    if (!diff.provision.length && !diff.revoke.length) {
      await this.refreshStatus(tenantId);
      return;
    }
    await launcher.alta({ tenant_id: tenantId, ...diff, trace_id: event.trace_id });
  }

  private async newTenantId(p: Partner): Promise<string> {
    const base = `tn_${slugify(p.name)}`;
    return (await this.d.db.tenant(base).get()).exists ? `${base}-${p.id}` : base;
  }

  /** Guarda cliente y contrato, y deja en `pendiente` lo que falta por dar de alta. Idempotente. */
  private async saveContract(customerId: string, tenantId: string, p: Partner): Promise<{ provision: Product[]; revoke: Product[] }> {
    const { db } = this.d;
    return db.fs.runTransaction(async (tx) => {
      const ref = db.tenant(tenantId);
      const current = (await tx.get(ref)).data();
      const states = new Map(
        (await tx.get(db.provisioning(tenantId))).docs.map((d) => [d.id as Product, d.data().state] as const),
      );
      const now = iso();
      const base = { name: p.name, tax_id: p.tax_id, country: p.country, admin_email: p.email, contracted: p.contracted, updated_at: now };
      if (!current) {
        tx.set(ref, {
          ...base,
          customer_id: customerId,
          odoo_mfw_partner_id: p.id,
          idp_tenant_id: null,
          status: needsErp(p.contracted) ? 'carga_inicial' : 'activo',
          created_at: now,
          baja_started_at: null,
          baja_completed_at: null,
          sessions_revoked_at: null,
          erp_disabled_at: null,
          routing: null,
          routing_check: null,
        });
      } else {
        tx.update(ref, { ...base, baja_started_at: null, baja_completed_at: null, sessions_revoked_at: null, erp_disabled_at: null });
      }
      const provision: Product[] = [];
      for (const product of p.contracted) {
        const state = states.get(product);
        if (state === undefined || state === 'revocado') {
          tx.set(db.provisioning(tenantId).doc(product), {
            state: isApiProduct(product) ? 'pendiente' : 'pendiente_manual',
            product_tenant_id: null,
            attempts: 0,
            last_error: null,
            first_error_at: null,
            next_retry_at: null,
            load_pending: false,
            updated_at: now,
          });
          provision.push(product);
        } else if (state === 'pendiente' || state === 'pendiente_manual') {
          provision.push(product);
        }
      }
      const revoke = [...states].filter(([x, s]) => !p.contracted.includes(x) && s !== 'revocado').map(([x]) => x);
      return { provision, revoke };
    });
  }

  private async beginLeaving(tenantId: string): Promise<Product[]> {
    const { db } = this.d;
    return db.fs.runTransaction(async (tx) => {
      const tenant = (await tx.get(db.tenant(tenantId))).data();
      const products = (await tx.get(db.provisioning(tenantId))).docs.filter((d) => d.data().state !== 'revocado').map((d) => d.id as Product);
      if (tenant && tenant.baja_started_at === null) {
        const now = iso();
        tx.update(db.tenant(tenantId), { baja_started_at: now, status: 'baja_en_curso', contracted: [], updated_at: now });
      }
      return products;
    });
  }

  private async tenant(tenantId: string): Promise<Tenant> {
    const t = (await this.d.db.tenant(tenantId).get()).data();
    if (!t) throw notFound('El cliente');
    return t;
  }

  async ensureAdmin(tenantId: string, traceId: string): Promise<void> {
    const t = await this.tenant(tenantId);
    if (!t.admin_email) return;
    let idp = t.idp_tenant_id;
    if (!idp) {
      idp = await this.d.identity.createIdpTenant(tenantId);
      await this.d.db.tenant(tenantId).update({ idp_tenant_id: idp });
    }
    // Un email, una identidad (ADR 0028): si ese email ya entra en otro sitio, el portal se queda sin administrador
    // y el alta sigue. Lo resuelve una persona; nunca se le da una segunda cuenta.
    const place = { level: 'portal', customerId: t.customer_id, tenantId } as const;
    if ((await reserveIdentity(this.d.db, t.admin_email, place)) === 'ocupada') {
      this.d.logger.warn({ alert: 'security_event', code: 'identidad_ocupada', tenant_id: tenantId }, 'el email del administrador ya tiene acceso en otro sitio');
      await this.record(traceId, tenantId, { action: 'administrador_portal', result: 'identidad_ocupada', target_system: 'idp' });
      return;
    }
    await this.d.identity.ensureClientAdmin(idp, tenantId, t.admin_email);
    await this.record(traceId, tenantId, { action: 'administrador_portal', result: 'ok', target_system: 'idp' });
  }

  /** Un intento de alta en un producto. El fallo queda en el estado; no se propaga para no parar a los demás. */
  async provision(tenantId: string, product: Product, traceId: string): Promise<ProvisionState> {
    const { db } = this.d;
    const tenant = await this.tenant(tenantId);
    const ref = db.provisioning(tenantId).doc(product);
    if (!isApiProduct(product)) {
      await this.openTask(tenantId, product, 'alta', tenant);
      return (await ref.get()).data()?.state ?? 'pendiente_manual';
    }

    const started = await db.fs.runTransaction(async (tx): Promise<Provisioning | null> => {
      const cur = (await tx.get(ref)).data();
      if (!cur) throw notFound('La provisión');
      const next: ProvisionState = cur.state === 'pendiente' || cur.state === 'en_curso' ? 'en_curso' : 'reintentando';
      const stuck = cur.state === next && Date.parse(cur.updated_at) < Date.now() - STUCK_MS;
      if (!stuck && !canTransition(cur.state, next)) return null;
      const updated: Provisioning = { ...cur, state: next, attempts: cur.attempts + 1, updated_at: iso() };
      tx.set(ref, updated);
      return updated;
    });
    if (!started) return (await ref.get()).data()?.state ?? 'pendiente';

    const adapter = this.d.adapters[product];
    try {
      const { product_tenant_id } = await adapter.createTenant({
        tenant_id: tenantId, name: tenant.name, tax_id: tenant.tax_id, country: tenant.country,
      });
      if (tenant.admin_email) await adapter.createAdminUser(tenantId, tenant.admin_email);
      const state = await this.finish(tenantId, product, started.state, 'activo', {
        product_tenant_id, last_error: null, first_error_at: null, next_retry_at: null, load_pending: needsErp([product]),
      });
      await this.record(traceId, tenantId, { action: 'alta_producto', result: state === 'activo' ? 'ok' : 'cancelada', target_system: product });
      if (state === 'activo') await this.launchLoad(tenantId, product);
      await this.refreshStatus(tenantId);
      return state;
    } catch (err) {
      const first = started.first_error_at ?? iso();
      const expired = Date.now() - Date.parse(first) >= RETRY_WINDOW_MS;
      const target: ProvisionState = expired && started.state === 'reintentando' ? 'fallido' : 'error';
      const state = await this.finish(tenantId, product, started.state, target, {
        last_error: errorMessage(err),
        first_error_at: first,
        next_retry_at: target === 'fallido' ? null : iso(Date.now() + retryDelayMs(started.attempts)),
      });
      this.d.logger.warn({ err, tenant_id: tenantId, product, trace_id: traceId, state }, 'alta en producto fallida');
      if (state === 'fallido') {
        this.d.logger.error({ alert: 'provision_failed', tenant_id: tenantId, product }, 'alta sin completar tras 24 h: requiere acción');
      }
      await this.record(traceId, tenantId, {
        action: 'alta_producto', result: 'error', target_system: product,
        http_status: (err as { httpStatus?: number | null }).httpStatus ?? null,
      });
      await this.refreshStatus(tenantId);
      return state;
    }
  }

  /** Cierra un intento solo si nadie cambió el estado entretanto (p. ej. una baja que llegó a mitad del alta). */
  private finish(tenantId: string, product: Product, from: ProvisionState, to: ProvisionState, patch: Partial<Provisioning>): Promise<ProvisionState> {
    const ref = this.d.db.provisioning(tenantId).doc(product);
    return this.d.db.fs.runTransaction(async (tx) => {
      const cur = (await tx.get(ref)).data();
      if (!cur) throw notFound('La provisión');
      if (cur.state !== from) return cur.state;
      assertTransition(from, to);
      tx.set(ref, { ...cur, ...patch, state: to, updated_at: iso() });
      return to;
    });
  }

  private async launchLoad(tenantId: string, product: Product): Promise<void> {
    if (!needsErp([product])) return;
    const connection = (await this.d.db.erpConnection(tenantId).get()).data();
    if (connection?.status !== 'conectado') {
      // La carga arrancará cuando el cliente conecte su ERP.
      await this.d.db.provisioning(tenantId).doc(product).update({ load_pending: false });
      return;
    }
    try {
      await this.d.erp.startInitialLoad(tenantId);
      await this.d.db.provisioning(tenantId).doc(product).update({ load_pending: false });
    } catch (err) {
      this.d.logger.warn({ err, tenant_id: tenantId, product }, 'carga inicial no lanzada; se reintentará');
    }
  }

  /** Corta el acceso en un producto. Si falla, queda en `revocando` y se reintenta en cada pasada del job. */
  async revoke(tenantId: string, product: Product, traceId: string): Promise<ProvisionState> {
    const { db } = this.d;
    const ref = db.provisioning(tenantId).doc(product);
    const before = await db.fs.runTransaction(async (tx): Promise<Provisioning | null> => {
      const cur = (await tx.get(ref)).data();
      if (!cur) return null;
      if (LEAVABLE.includes(cur.state)) {
        const manualNeverDone = cur.state === 'pendiente_manual';
        const to: ProvisionState = manualNeverDone ? 'revocado' : 'revocando';
        assertTransition(cur.state, to);
        tx.set(ref, { ...cur, state: to, attempts: 0, last_error: null, first_error_at: null, next_retry_at: iso(), updated_at: iso() });
      }
      return cur;
    });
    if (!before || before.state === 'revocado') return 'revocado';

    if (!isApiProduct(product)) {
      const tenant = await this.tenant(tenantId);
      if (before.state === 'pendiente_manual') {
        await this.cancelTasks(tenantId, product);
        await this.record(traceId, tenantId, { action: 'baja_producto', result: 'ok', target_system: product });
        return 'revocado';
      }
      await this.openTask(tenantId, product, 'baja', tenant);
      return 'revocando';
    }
    try {
      await this.d.adapters[product].revokeAccess(tenantId);
      await this.finish(tenantId, product, 'revocando', 'revocado', { next_retry_at: null, last_error: null });
      await this.record(traceId, tenantId, { action: 'baja_producto', result: 'ok', target_system: product });
      return 'revocado';
    } catch (err) {
      const cur = (await ref.get()).data();
      const attempts = (cur?.attempts ?? 0) + 1;
      // La baja tiene un objetivo de 15 min: aquí la espera nunca pasa de 1 min.
      await ref.update({ attempts, last_error: errorMessage(err), first_error_at: cur?.first_error_at ?? iso(), next_retry_at: iso(Date.now() + 60_000) });
      this.d.logger.warn({ err, tenant_id: tenantId, product, trace_id: traceId }, 'revocación fallida; se reintentará');
      await this.record(traceId, tenantId, {
        action: 'baja_producto', result: 'error', target_system: product,
        http_status: (err as { httpStatus?: number | null }).httpStatus ?? null,
      });
      return 'revocando';
    }
  }

  async revokeSessions(tenantId: string, traceId: string): Promise<void> {
    const t = await this.tenant(tenantId);
    const users = t.idp_tenant_id ? await this.d.identity.revokeAll(t.idp_tenant_id) : 0;
    await this.d.db.tenant(tenantId).update({ sessions_revoked_at: iso() });
    await this.record(traceId, tenantId, { action: 'sesiones_revocadas', result: 'ok', target_system: 'idp', target_field: `${users} usuarios` });
  }

  async disableErp(tenantId: string, traceId: string): Promise<void> {
    await this.d.erp.disable(tenantId, traceId);
    await this.d.db.tenant(tenantId).update({ erp_disabled_at: iso() });
    await this.record(traceId, tenantId, { action: 'credencial_erp_desactivada', result: 'ok', target_system: 'erp' });
  }

  refreshStatus(tenantId: string): Promise<unknown> {
    return refreshTenantStatus(this.d.db, tenantId, needsErp);
  }

  /** Reintento pedido por un operador: no espera al backoff y reabre el plazo de 24 h. */
  async retryNow(tenantId: string, product: Product, actor: string, traceId: string): Promise<ProvisionState> {
    const ref = this.d.db.provisioning(tenantId).doc(product);
    const cur = (await ref.get()).data();
    if (!cur) throw notFound('La provisión');
    if (cur.state !== 'error' && cur.state !== 'fallido') throw conflict(`No se puede reintentar en estado ${cur.state}`);
    await ref.update({ attempts: 0, first_error_at: null });
    await this.record(traceId, tenantId, { action: 'reintento_manual', result: 'ok', target_system: product, actor });
    return this.provision(tenantId, product, traceId);
  }

  private async openTask(tenantId: string, product: Product, kind: 'alta' | 'baja', tenant: Tenant): Promise<void> {
    const open = await this.d.db.tasks
      .where('tenant_id', '==', tenantId).where('product', '==', product).where('kind', '==', kind).where('status', '==', 'abierta').limit(1).get();
    if (!open.empty) return;
    const label = PRODUCT_LABEL[product];
    await this.d.db.tasks.add({
      customer_id: tenant.customer_id,
      tenant_id: tenantId,
      product,
      kind,
      title: kind === 'alta' ? `Crear la organización en ${label}` : `Revocar el acceso en ${label}`,
      detail:
        kind === 'alta'
          ? `${label} no tiene API de provisión en la v1: crea la organización de ${tenant.name} e invita a su administrador.`
          : `${tenant.name} ya no tiene contratado ${label}: desactiva la organización y sus usuarios. Objetivo: menos de 15 min.`,
      status: 'abierta',
      created_at: iso(),
      done_by: null,
      done_at: null,
    });
  }

  private async cancelTasks(tenantId: string, product: Product): Promise<void> {
    const open = await this.d.db.tasks.where('tenant_id', '==', tenantId).where('product', '==', product).where('status', '==', 'abierta').get();
    await Promise.all(open.docs.map((d) => d.ref.update({ status: 'cancelada' })));
  }

  /** El operador cierra la tarea: el alta manual pasa a `activo` y la baja manual a `revocado`. */
  async completeTask(taskId: string, actor: string, traceId: string): Promise<void> {
    const { db } = this.d;
    const done = await db.fs.runTransaction(async (tx) => {
      const ref = db.tasks.doc(taskId);
      const task = (await tx.get(ref)).data();
      if (!task) throw notFound('La tarea');
      if (task.status !== 'abierta') throw conflict('La tarea ya no está abierta');
      const provRef = db.provisioning(task.tenant_id).doc(task.product);
      const prov = (await tx.get(provRef)).data();
      if (!prov) throw notFound('La provisión');
      const to: ProvisionState = task.kind === 'alta' ? 'activo' : 'revocado';
      assertTransition(prov.state, to);
      tx.set(provRef, { ...prov, state: to, next_retry_at: null, updated_at: iso() });
      tx.update(ref, { status: 'hecha', done_by: actor, done_at: iso() });
      return task;
    });
    await this.record(traceId, done.tenant_id, {
      action: done.kind === 'alta' ? 'alta_producto' : 'baja_producto', result: 'ok', target_system: done.product, actor,
    });
    await this.refreshStatus(done.tenant_id);
  }

  /** Job periódico: retoma altas con reintento vencido, intentos muertos y bajas sin terminar. */
  async runRetries(newTrace: () => string): Promise<{ provisioned: number; revoked: number }> {
    const { db } = this.d;
    let provisioned = 0;
    let revoked = 0;
    const tenants = await db.tenants.where('status', '!=', 'baja_completada').get();
    for (const t of tenants.docs) {
      const tenant = t.data();
      const leaving = tenant.baja_started_at !== null;
      const trace = newTrace();
      let touched = false;
      for (const doc of (await db.provisioning(t.id).get()).docs) {
        const product = doc.id as Product;
        const p = doc.data();
        const due = p.next_retry_at !== null && Date.parse(p.next_retry_at) <= Date.now();
        const stuck = Date.parse(p.updated_at) < Date.now() - STUCK_MS;
        const mustLeave = leaving || !tenant.contracted.includes(product);
        try {
          if (mustLeave && p.state !== 'revocado') {
            if (p.state !== 'revocando' || due) {
              touched = true;
              if ((await this.revoke(t.id, product, trace)) === 'revocado') revoked++;
            }
          } else if ((p.state === 'error' && due) || (stuck && ['pendiente', 'en_curso', 'reintentando'].includes(p.state))) {
            touched = true;
            if ((await this.provision(t.id, product, trace)) === 'activo') provisioned++;
          } else if (p.state === 'activo' && p.load_pending) {
            await this.launchLoad(t.id, product);
          }
        } catch (err) {
          this.d.logger.error({ err, tenant_id: t.id, product }, 'reintento interrumpido');
        }
      }
      if (leaving) {
        if (!tenant.sessions_revoked_at) await this.attempt(t.id, () => this.revokeSessions(t.id, trace));
        if (!tenant.erp_disabled_at) await this.attempt(t.id, () => this.disableErp(t.id, trace));
        touched = true;
      }
      // Si `erp-connector` se cortó entre cerrar la carga y recalcular el estado, aquí se recalcula.
      if (touched || tenant.status === 'carga_inicial') {
        const status = await this.refreshStatus(t.id);
        if (leaving && status !== 'baja_completada' && Date.now() - Date.parse(tenant.baja_started_at as string) > REVOKE_TARGET_MS) {
          this.d.logger.error({ alert: 'revoke_overdue', tenant_id: t.id }, 'la baja supera los 15 minutos');
        }
      }
    }
    return { provisioned, revoked };
  }

  private async attempt(tenantId: string, fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (err) {
      this.d.logger.error({ err, tenant_id: tenantId }, 'paso de baja fallido; se reintentará');
    }
  }

  /** Job diario: borra los datos de los clientes con la baja completada hace más de 30 días. El lineage se queda. */
  async purgeExpired(now = Date.now()): Promise<string[]> {
    const { db } = this.d;
    const limit = new Date(now - RETENTION_DAYS * DAY_MS).toISOString();
    const snap = await db.tenants.where('status', '==', 'baja_completada').get();
    const purged: string[] = [];
    for (const t of snap.docs) {
      const tenant = t.data();
      if (!tenant.baja_completed_at || tenant.baja_completed_at > limit) continue;
      for (const name of ['quarantine', 'parked', 'mappings', 'tasks', 'record_state', 'writeback_state', 'failed_messages']) {
        const writer = db.fs.bulkWriter();
        const docs = await db.fs.collection(name).where('tenant_id', '==', t.id).select().get();
        docs.docs.forEach((d) => void writer.delete(d.ref));
        await writer.close();
      }
      await this.d.payloads.deleteTenant(t.id);
      if (tenant.idp_tenant_id) await this.d.identity.deleteIdpTenant(tenant.idp_tenant_id);
      await db.fs.recursiveDelete(t.ref);
      purged.push(t.id);
    }
    return purged;
  }

  static requireProduct(value: string, allowed: readonly string[]): Product {
    if (!allowed.includes(value)) throw new BrujulaError('invalid', 'Producto no válido', { status: 400 });
    return value as Product;
  }
}
