import { randomBytes } from 'node:crypto';
import type { CollectionReference, DocumentData, Firestore, FirestoreDataConverter, Transaction } from '@google-cloud/firestore';
import { BrujulaError, MFW_CUSTOMER_ID, type Role } from '@brujula/shared';
import type { z } from 'zod';
import { diff, shaOf, stableJson, type ConfigAuditStore } from './audit.js';
import { typeMeta, usableBy, type ConnectorTypeId } from './catalog.js';
import {
  configEpochSchema,
  connectionSchema,
  connectionSpecSchema,
  systemSchema,
  targetStateSchema,
  versionSchema,
  type Connection,
  type ConnectionSpec,
  type Finding,
  type System,
  type TargetState,
  type Version,
} from './schema.js';
import { hasErrors, validateSpec, type ExtraCheck } from './validate.js';

/**
 * Quién puede hacer qué con la configuración de su cliente (diseño multicliente §3 y §6.2).
 * La consola lo comprueba antes de llamar; el servicio lo vuelve a comprobar con el rol que recibe.
 * Ni el portal ni la plataforma tocan la configuración de un cliente.
 */
export const CONFIG_PERMISSIONS = {
  'sistemas.gestionar': ['customer_admin'],
  'conexiones.editar': ['customer_admin'],
  'conexiones.publicar': ['customer_admin'],
  'conexiones.operar': ['customer_admin', 'customer_operator'],
} as const satisfies Record<string, readonly Role[]>;
export type ConfigPermission = keyof typeof CONFIG_PERMISSIONS;

export interface Actor {
  email: string;
  role: Role;
  /** Cliente de la sesión. Todo lo que el actor crea es suyo, y nada de otro cliente existe para él. */
  customerId: string;
}

export interface ConfigServiceDeps {
  fs: Firestore;
  audit: ConfigAuditStore;
  /** En local los servidores falsos van por HTTP. */
  allowHttp?: boolean;
  now?: () => Date;
  /** Comprobaciones con datos reales del origen (PR 5). */
  extraChecks?: ExtraCheck;
}

const newId = (prefix: 'sys' | 'con'): string => {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return `${prefix}_${[...randomBytes(12)].map((b) => alphabet[b % alphabet.length]).join('')}`;
};

function converter<T extends DocumentData>(schema: z.ZodType<T>): FirestoreDataConverter<T> {
  return { toFirestore: (d) => d as DocumentData, fromFirestore: (s) => schema.parse(s.data()) };
}

const conflict = (): BrujulaError =>
  new BrujulaError('conflicto', 'Otra persona ha cambiado esta configuración. Recarga y vuelve a intentarlo.', { status: 409 });
const notFound = (what: string): BrujulaError => new BrujulaError('no_encontrado', `${what} no existe`, { status: 404 });
const invalid = (message: string): BrujulaError => new BrujulaError('no_valido', message, { status: 400 });

export class ConfigService {
  private readonly now: () => Date;
  constructor(private readonly d: ConfigServiceDeps) {
    this.now = d.now ?? (() => new Date());
  }

  // ── Colecciones ─────────────────────────────────────────────────────────────────────────────
  get systems(): CollectionReference<System> {
    return this.d.fs.collection('systems').withConverter(converter(systemSchema));
  }
  get connections(): CollectionReference<Connection> {
    return this.d.fs.collection('connections').withConverter(converter(connectionSchema));
  }
  versions(connectionId: string): CollectionReference<Version> {
    return this.connections.doc(connectionId).collection('versions').withConverter(converter(versionSchema));
  }
  targets(connectionId: string): CollectionReference<TargetState> {
    return this.connections.doc(connectionId).collection('targets').withConverter(converter(targetStateSchema));
  }
  /** Una época por cliente final, o por cliente si la conexión es suya. */
  private epochRef(c: Pick<Connection, 'customer_id' | 'tenant_id'>) {
    return this.d.fs.collection('config_epoch').doc(c.tenant_id ?? c.customer_id).withConverter(converter(configEpochSchema));
  }

  /** Lo de otro cliente responde como si no existiera. */
  private own<T extends { customer_id: string } | { owner: { customer_id: string } }>(value: T | undefined, actor: Actor, what: string): T {
    const owner = value ? ('owner' in value ? value.owner.customer_id : value.customer_id) : null;
    if (!value || owner !== actor.customerId) throw notFound(what);
    return value;
  }

  /** El cliente final tiene que ser del cliente de la sesión. Los documentos antiguos sin cliente son de MobilityForWork. */
  private async ownTenant(tenantId: string, actor: Actor): Promise<void> {
    const t = (await this.d.fs.collection('tenants').doc(tenantId).get()).data() as { customer_id?: string } | undefined;
    if (!t || (t.customer_id ?? MFW_CUSTOMER_ID) !== actor.customerId) throw notFound('El cliente final');
  }

  private authorize(actor: Actor, permission: ConfigPermission): void {
    if (!(CONFIG_PERMISSIONS[permission] as readonly Role[]).includes(actor.role)) {
      throw new BrujulaError('sin_permiso', 'Tu rol no permite esta acción.', { status: 403 });
    }
  }

  private async audit(
    actor: Actor,
    row: { object_type: 'sistema' | 'conexion' | 'destino'; object_id: string; tenant_id: string | null; version: number | null; action: string },
    before: unknown,
    after: unknown,
  ): Promise<void> {
    await this.d.audit.record({
      ts: this.now().toISOString(),
      actor: actor.email,
      role: actor.role,
      customer_id: actor.customerId,
      ...row,
      before_sha256: shaOf(before),
      after_sha256: shaOf(after),
      diff: JSON.stringify(diff(before ?? {}, after ?? {})),
    });
  }

  // ── Sistemas ────────────────────────────────────────────────────────────────────────────────
  private parseConfig(type: ConnectorTypeId, config: unknown): Record<string, unknown> {
    const parsed = typeMeta(type).config(this.d.allowHttp ?? false).safeParse(config ?? {});
    if (!parsed.success) throw invalid(`Configuración no válida para ${typeMeta(type).label}: ${parsed.error.issues[0]?.message ?? ''}`);
    return parsed.data;
  }

  async createSystem(
    input: { type: ConnectorTypeId; name: string; tenant_id?: string | null; config: unknown },
    actor: Actor,
  ): Promise<{ id: string; system: System }> {
    this.authorize(actor, 'sistemas.gestionar');
    if (!usableBy(input.type, actor.customerId)) throw invalid('Ese sistema no está disponible para tu empresa');
    const tenantId = input.tenant_id ?? null;
    if (tenantId) await this.ownTenant(tenantId, actor);
    const meta = typeMeta(input.type);
    const ts = this.now().toISOString();
    const system = systemSchema.parse({
      type: input.type,
      name: input.name,
      owner: { customer_id: actor.customerId, tenant_id: tenantId },
      config: this.parseConfig(input.type, input.config),
      auth: { method: meta.auth[0], secret_ref: null },
      status: 'activo',
      rev: 0,
      created_at: ts,
      created_by: actor.email,
      updated_at: ts,
      updated_by: actor.email,
    });
    const id = newId('sys');
    await this.systems.doc(id).create(system);
    await this.audit(actor, { object_type: 'sistema', object_id: id, tenant_id: system.owner.tenant_id, version: null, action: 'crear' }, null, system);
    return { id, system };
  }

  /** Cambia nombre, configuración o estado. El tipo y el dueño no cambian: se crea otro sistema. */
  async updateSystem(
    id: string,
    patch: { name?: string; config?: unknown; status?: System['status'] },
    expectedRev: number,
    actor: Actor,
  ): Promise<System> {
    this.authorize(actor, 'sistemas.gestionar');
    const ref = this.systems.doc(id);
    const { before, after } = await this.d.fs.runTransaction(async (tx) => {
      const before = this.own((await tx.get(ref)).data(), actor, 'El sistema');
      if (before.rev !== expectedRev) throw conflict();
      const after = systemSchema.parse({
        ...before,
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.config !== undefined ? { config: this.parseConfig(before.type, patch.config) } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        rev: before.rev + 1,
        updated_at: this.now().toISOString(),
        updated_by: actor.email,
      });
      tx.set(ref, after);
      return { before, after };
    });
    await this.audit(actor, { object_type: 'sistema', object_id: id, tenant_id: after.owner.tenant_id, version: null, action: 'editar' }, strip(before), strip(after));
    return after;
  }

  // ── Conexiones y versiones ──────────────────────────────────────────────────────────────────
  async createConnection(input: { tenant_id?: string | null; name: string; source_system_id: string; spec?: ConnectionSpec }, actor: Actor): Promise<{ id: string }> {
    this.authorize(actor, 'conexiones.editar');
    const tenantId = input.tenant_id ?? null;
    if (tenantId) await this.ownTenant(tenantId, actor);
    const source = this.own((await this.systems.doc(input.source_system_id).get()).data(), actor, 'El sistema de origen');
    if (source.owner.tenant_id !== tenantId) throw invalid('El origen tiene que ser un sistema de esta conexión');
    const ts = this.now().toISOString();
    const id = newId('con');
    const spec = connectionSpecSchema.parse(input.spec ?? { objects: [], trigger: { kind: 'webhook' }, targets: [] });
    const connection = connectionSchema.parse({
      customer_id: actor.customerId,
      tenant_id: tenantId,
      name: input.name,
      source_system_id: input.source_system_id,
      published_version: null,
      draft_version: 1,
      publish_history: [],
      last_version: 1,
      status: 'borrador',
      rev: 0,
      created_at: ts,
      created_by: actor.email,
      updated_at: ts,
      updated_by: actor.email,
    });
    const version = this.newVersion(1, spec, actor, ts);
    const batch = this.d.fs.batch();
    batch.create(this.connections.doc(id), connection);
    batch.create(this.versions(id).doc('1'), version);
    await batch.commit();
    await this.audit(actor, { object_type: 'conexion', object_id: id, tenant_id: tenantId, version: 1, action: 'crear' }, null, { ...connection, spec });
    return { id };
  }

  private newVersion(n: number, spec: ConnectionSpec, actor: Actor, ts: string): Version {
    return versionSchema.parse({
      n,
      state: 'borrador',
      spec,
      spec_sha256: shaOf(spec),
      validation: null,
      published: null,
      created_at: ts,
      created_by: actor.email,
      updated_at: ts,
      updated_by: actor.email,
    });
  }

  private async locked(tx: Transaction, connectionId: string, expectedRev: number, actor: Actor): Promise<Connection> {
    const c = this.own((await tx.get(this.connections.doc(connectionId))).data(), actor, 'La conexión');
    if (c.rev !== expectedRev) throw conflict();
    return c;
  }

  private bump(c: Connection, actor: Actor, patch: Partial<Connection>): Connection {
    return connectionSchema.parse({ ...c, ...patch, rev: c.rev + 1, updated_at: this.now().toISOString(), updated_by: actor.email });
  }

  /**
   * Guarda el borrador. Si no hay borrador, crea la versión siguiente. Editar una versión validada la devuelve a
   * borrador: hay que volver a validarla. Las versiones publicadas y sustituidas no se tocan nunca.
   */
  async saveDraft(connectionId: string, specInput: unknown, expectedRev: number, actor: Actor): Promise<{ version: number; rev: number }> {
    this.authorize(actor, 'conexiones.editar');
    const spec = connectionSpecSchema.parse(specInput);
    const ts = this.now().toISOString();
    const result = await this.d.fs.runTransaction(async (tx) => {
      const c = await this.locked(tx, connectionId, expectedRev, actor);
      const draftRef = c.draft_version ? this.versions(connectionId).doc(String(c.draft_version)) : null;
      const before = draftRef ? (await tx.get(draftRef)).data() : undefined;
      const n = c.draft_version ?? c.last_version + 1;
      const version: Version = before
        ? versionSchema.parse({ ...before, spec, spec_sha256: shaOf(spec), state: 'borrador', validation: null, updated_at: ts, updated_by: actor.email })
        : this.newVersion(n, spec, actor, ts);
      tx.set(this.versions(connectionId).doc(String(n)), version);
      const next = this.bump(c, actor, { draft_version: n, last_version: Math.max(c.last_version, n) });
      tx.set(this.connections.doc(connectionId), next);
      return { c, n, before: before?.spec ?? null, rev: next.rev };
    });
    await this.audit(
      actor,
      { object_type: 'conexion', object_id: connectionId, tenant_id: result.c.tenant_id, version: result.n, action: 'guardar_borrador' },
      result.before,
      spec,
    );
    return { version: result.n, rev: result.rev };
  }

  /** Valida el borrador. Con errores sigue en borrador; sin errores pasa a `validada` y queda congelado por su hash. */
  async validate(connectionId: string, expectedRev: number, actor: Actor): Promise<{ ok: boolean; findings: Finding[]; rev: number }> {
    this.authorize(actor, 'conexiones.editar');
    const c = this.own((await this.connections.doc(connectionId).get()).data(), actor, 'La conexión');
    if (c.rev !== expectedRev) throw conflict();
    if (!c.draft_version) throw invalid('No hay ningún borrador que validar');
    const draft = (await this.versions(connectionId).doc(String(c.draft_version)).get()).data();
    if (!draft) throw notFound('El borrador');

    const ids = new Set([c.source_system_id, ...draft.spec.targets.map((t) => t.system_id)]);
    const snaps = ids.size ? await this.d.fs.getAll(...[...ids].map((id) => this.systems.doc(id))) : [];
    const systems = new Map(snaps.filter((s) => s.exists).map((s) => [s.id, s.data() as System]));
    const ctx = { connection: c, systems };
    const findings = validateSpec(draft.spec, ctx);
    if (!hasErrors(findings) && this.d.extraChecks) findings.push(...(await this.d.extraChecks(draft.spec, ctx)));
    const ok = !hasErrors(findings);
    const ts = this.now().toISOString();

    const rev = await this.d.fs.runTransaction(async (tx) => {
      const current = await this.locked(tx, connectionId, expectedRev, actor);
      const ref = this.versions(connectionId).doc(String(draft.n));
      const v = (await tx.get(ref)).data();
      // Si el borrador cambió mientras se validaba, el resultado no vale.
      if (!v || v.spec_sha256 !== draft.spec_sha256 || current.draft_version !== draft.n) throw conflict();
      tx.set(
        ref,
        versionSchema.parse({
          ...v,
          state: ok ? 'validada' : 'borrador',
          validation: { at: ts, by: actor.email, ok, spec_sha256: v.spec_sha256, findings },
          updated_at: ts,
          updated_by: actor.email,
        }),
      );
      const next = this.bump(current, actor, {});
      tx.set(this.connections.doc(connectionId), next);
      return next.rev;
    });
    await this.audit(
      actor,
      { object_type: 'conexion', object_id: connectionId, tenant_id: c.tenant_id, version: draft.n, action: ok ? 'validar' : 'validar_con_errores' },
      null,
      { ok, errors: findings.filter((x) => x.level === 'error').map((x) => x.code) },
    );
    return { ok, findings, rev };
  }

  /** Publica el borrador validado. Solo corre lo publicado; las cachés se invalidan con `config_epoch`. */
  async publish(connectionId: string, expectedRev: number, actor: Actor): Promise<{ version: number; rev: number }> {
    this.authorize(actor, 'conexiones.publicar');
    const ts = this.now().toISOString();
    const r = await this.d.fs.runTransaction(async (tx) => {
      const c = await this.locked(tx, connectionId, expectedRev, actor);
      if (!c.draft_version) throw invalid('No hay ningún borrador que publicar');
      if (c.status === 'desactivada') throw invalid('La conexión está desactivada');
      const draftRef = this.versions(connectionId).doc(String(c.draft_version));
      const draft = (await tx.get(draftRef)).data();
      if (!draft) throw notFound('El borrador');
      if (draft.state !== 'validada' || draft.validation?.spec_sha256 !== draft.spec_sha256 || !draft.validation.ok) {
        throw invalid('Valida el borrador antes de publicarlo');
      }
      const prevRef = c.published_version ? this.versions(connectionId).doc(String(c.published_version)) : null;
      const prev = prevRef ? (await tx.get(prevRef)).data() : undefined;
      const epoch = (await tx.get(this.epochRef(c))).data();

      if (prevRef && prev) tx.set(prevRef, versionSchema.parse({ ...prev, state: 'sustituida', updated_at: ts, updated_by: actor.email }));
      tx.set(draftRef, versionSchema.parse({ ...draft, state: 'publicada', published: { at: ts, by: actor.email }, updated_at: ts, updated_by: actor.email }));
      const next = this.bump(c, actor, {
        published_version: draft.n,
        draft_version: null,
        publish_history: [...c.publish_history, draft.n],
        status: 'publicada',
      });
      tx.set(this.connections.doc(connectionId), next);
      tx.set(this.epochRef(c), { epoch: (epoch?.epoch ?? 0) + 1, updated_at: ts });
      return { c, n: draft.n, before: prev?.spec ?? null, after: draft.spec, rev: next.rev };
    });
    await this.audit(actor, { object_type: 'conexion', object_id: connectionId, tenant_id: r.c.tenant_id, version: r.n, action: 'publicar' }, r.before, r.after);
    return { version: r.n, rev: r.rev };
  }

  /** Vuelve a publicar la versión publicada anterior, sin contenido nuevo. */
  async rollback(connectionId: string, expectedRev: number, actor: Actor): Promise<{ version: number; rev: number }> {
    this.authorize(actor, 'conexiones.publicar');
    const ts = this.now().toISOString();
    const r = await this.d.fs.runTransaction(async (tx) => {
      const c = await this.locked(tx, connectionId, expectedRev, actor);
      const history = c.publish_history;
      const current = history.at(-1);
      const target = history.at(-2);
      if (current === undefined || target === undefined) throw invalid('No hay una versión anterior a la que volver');
      const curRef = this.versions(connectionId).doc(String(current));
      const tgtRef = this.versions(connectionId).doc(String(target));
      const [cur, tgt] = [(await tx.get(curRef)).data(), (await tx.get(tgtRef)).data()];
      const epoch = (await tx.get(this.epochRef(c))).data();
      if (!cur || !tgt) throw notFound('La versión');
      tx.set(curRef, versionSchema.parse({ ...cur, state: 'sustituida', updated_at: ts, updated_by: actor.email }));
      tx.set(tgtRef, versionSchema.parse({ ...tgt, state: 'publicada', published: { at: ts, by: actor.email }, updated_at: ts, updated_by: actor.email }));
      const next = this.bump(c, actor, { published_version: target, publish_history: history.slice(0, -1) });
      tx.set(this.connections.doc(connectionId), next);
      tx.set(this.epochRef(c), { epoch: (epoch?.epoch ?? 0) + 1, updated_at: ts });
      return { c, n: target, before: cur.spec, after: tgt.spec, rev: next.rev };
    });
    await this.audit(actor, { object_type: 'conexion', object_id: connectionId, tenant_id: r.c.tenant_id, version: r.n, action: 'rollback' }, r.before, r.after);
    return { version: r.n, rev: r.rev };
  }

  /** Desactiva o reactiva una conexión entera. Desactivada no mueve datos aunque tenga versión publicada. */
  async setConnectionActive(connectionId: string, active: boolean, expectedRev: number, actor: Actor): Promise<{ rev: number }> {
    this.authorize(actor, 'conexiones.publicar');
    const r = await this.d.fs.runTransaction(async (tx) => {
      const c = await this.locked(tx, connectionId, expectedRev, actor);
      const epoch = (await tx.get(this.epochRef(c))).data();
      const status: Connection['status'] = active ? (c.published_version ? 'publicada' : 'borrador') : 'desactivada';
      const next = this.bump(c, actor, { status });
      tx.set(this.connections.doc(connectionId), next);
      tx.set(this.epochRef(c), { epoch: (epoch?.epoch ?? 0) + 1, updated_at: this.now().toISOString() });
      return { c, next };
    });
    await this.audit(
      actor,
      { object_type: 'conexion', object_id: connectionId, tenant_id: r.c.tenant_id, version: r.c.published_version, action: active ? 'activar' : 'desactivar' },
      { status: r.c.status },
      { status: r.next.status },
    );
    return { rev: r.next.rev };
  }

  /** Activa o desactiva un destino de la versión publicada. Es estado de ejecución: no crea versión. */
  async setTargetEnabled(connectionId: string, targetId: string, enabled: boolean, actor: Actor): Promise<TargetState> {
    this.authorize(actor, 'conexiones.operar');
    const c = this.own((await this.connections.doc(connectionId).get()).data(), actor, 'La conexión');
    if (!c.published_version) throw invalid('La conexión no tiene versión publicada');
    const v = (await this.versions(connectionId).doc(String(c.published_version)).get()).data();
    if (!v?.spec.targets.some((t) => t.target_id === targetId)) throw notFound('El destino');
    const ref = this.targets(connectionId).doc(targetId);
    const state = targetStateSchema.parse({ enabled, changed_by: actor.email, changed_at: this.now().toISOString() });
    const before = await this.d.fs.runTransaction(async (tx) => {
      const prev = (await tx.get(ref)).data();
      const epoch = (await tx.get(this.epochRef(c))).data();
      tx.set(ref, state);
      tx.set(this.epochRef(c), { epoch: (epoch?.epoch ?? 0) + 1, updated_at: state.changed_at });
      return prev;
    });
    await this.audit(
      actor,
      { object_type: 'destino', object_id: `${connectionId}/${targetId}`, tenant_id: c.tenant_id, version: c.published_version, action: enabled ? 'activar' : 'desactivar' },
      { enabled: before?.enabled ?? true },
      { enabled },
    );
    return state;
  }
}

/** Sin `rev` ni marcas de tiempo, para que el diff muestre solo lo que cambió de verdad. */
const strip = (s: System): Record<string, unknown> => {
  const { rev: _rev, updated_at: _u, updated_by: _b, ...rest } = s;
  return JSON.parse(stableJson(rest)) as Record<string, unknown>;
};
