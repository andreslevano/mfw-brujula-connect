import { CATALOG } from '@brujula/shared/catalog';
import { describe, expect, it } from 'vitest';
import {
  CONFIG_PERMISSIONS,
  CONNECTOR_TYPES,
  connectionSpecSchema,
  diff,
  hasErrors,
  isDataTarget,
  shaOf,
  systemSchema,
  validateSpec,
  type ConnectionSpec,
  type System,
} from '../src/index.js';

const ts = '2026-12-15T10:00:00.000Z';
const sys = (type: System['type'], owner: System['owner'], extra: Partial<System> = {}): System =>
  systemSchema.parse({
    type, name: type, owner, config: {}, auth: { method: 'api_key' }, status: 'activo', rev: 0,
    created_at: ts, created_by: 'test-only@mfw.example', updated_at: ts, updated_by: 'test-only@mfw.example', ...extra,
  });
const MFW = 'cus_mobilityforwork';
const OTHER = 'cus_test-only-otro';
const TENANT = 'tn_agricola-los-andes';
const mfw = { customer_id: MFW, tenant_id: null };
const systems = new Map<string, System>([
  ['sys_odoo00000000', sys('odoo-19', { customer_id: MFW, tenant_id: TENANT })],
  ['sys_norte0000000', sys('norte', mfw)],
  ['sys_avocat000000', sys('avocat', mfw)],
  ['sys_sur000000000', sys('sur', mfw)],
  ['sys_ajeno0000000', sys('webhook', { customer_id: MFW, tenant_id: 'tn_otro-cliente' })],
  ['sys_odooajeno000', sys('odoo-19', { customer_id: MFW, tenant_id: 'tn_otro-cliente' })],
  ['sys_otrocliente0', sys('odoo-19', { customer_id: OTHER, tenant_id: null })],
  ['sys_nortedeotro0', sys('norte', { customer_id: OTHER, tenant_id: null })],
  ['sys_webhookmfw00', sys('webhook', mfw)],
]);
const ctx = (source = 'sys_odoo00000000', customer = MFW, tenant: string | null = TENANT) => ({ connection: { customer_id: customer, tenant_id: tenant, source_system_id: source }, systems });
const spec = (over: Partial<ConnectionSpec> = {}): ConnectionSpec =>
  connectionSpecSchema.parse({
    objects: ['material', 'proveedor'],
    trigger: { kind: 'webhook' },
    targets: [
      {
        target_id: 'norte',
        system_id: 'sys_norte0000000',
        objects: [{ entity: 'material', fields: ['codigo', 'nombre', 'udm'] }],
        returns: [{ entity: 'huella', writeback: { kg_co2e: 'x_brujula_huella_kg' } }],
      },
      { target_id: 'avocat', system_id: 'sys_avocat000000', objects: [{ entity: 'proveedor', fields: ['razon_social', 'id_fiscal'] }] },
    ],
    ...over,
  });
const codes = (s: ConnectionSpec, c = ctx()) => validateSpec(s, c).filter((f) => f.level === 'error').map((f) => f.code);

describe('validación estructural de una versión', () => {
  it('una conexión como la de hoy (Odoo → Norte y Avocat) es válida', () => {
    expect(codes(spec())).toEqual([]);
  });

  it('Sur, WM Suite y Manglai son solo de provisión: no pueden ser destino de datos (ADR 0024)', () => {
    for (const t of ['sur', 'wm-suite', 'manglai'] as const) expect(isDataTarget(t)).toBe(false);
    const s = spec({ targets: [{ target_id: 'sur', system_id: 'sys_sur000000000', objects: [{ entity: 'material', fields: ['codigo'], filters: [], mapping: [] }], returns: [] }] });
    expect(codes(s)).toContain('solo_provision');
  });

  it('los datos de un cliente no van a sistemas de otro cliente ni salen de un origen ajeno', () => {
    const s = spec({ targets: [{ target_id: 'fuera', system_id: 'sys_ajeno0000000', objects: [{ entity: 'material', fields: ['codigo'], filters: [], mapping: [] }], returns: [] }] });
    expect(codes(s)).toContain('destino_ajeno');
    expect(codes(spec(), ctx('sys_odooajeno000'))).toContain('origen_ajeno');
  });

  it('un cliente no usa sistemas de otro cliente, ni los productos de MobilityForWork aunque los registre (C9)', () => {
    // Otro cliente con su propio Odoo: Norte y Avocat de MobilityForWork le son ajenos.
    expect(codes(spec(), ctx('sys_otrocliente0', OTHER, null))).toContain('destino_ajeno');
    // Y un Norte a su nombre tampoco vale: el catálogo no se lo enseña.
    const own = spec({ targets: [{ target_id: 'norte', system_id: 'sys_nortedeotro0', objects: [{ entity: 'material', fields: ['codigo'], filters: [], mapping: [] }], returns: [] }] });
    expect(codes(own, ctx('sys_otrocliente0', OTHER, null))).toContain('destino_ajeno');
  });

  it('un sistema que aún no está disponible (PLANNED o WAITING_API) cabe en un borrador, pero no se publica', () => {
    const s = spec({ targets: [{ target_id: 'webhook', system_id: 'sys_webhookmfw00', objects: [{ entity: 'material', fields: ['codigo'], filters: [], mapping: [] }], returns: [] }] });
    expect(codes(s)).toContain('sistema_no_disponible');
  });

  it('el contrato, los filtros y el mapping solo usan campos del modelo canónico', () => {
    const s = spec();
    const t = s.targets[0];
    t?.objects[0]?.fields.push('precio_secreto');
    t?.objects[0]?.filters.push({ field: 'inventado', op: 'eq', value: 'x' });
    t?.objects[0]?.mapping.push({ source: 'default_code', canonical: 'otro', status: 'aprobado', confidence: 100, decided_by: null });
    expect(codes(s)).toEqual(expect.arrayContaining(['campo_desconocido', 'filtro_desconocido', 'mapping_desconocido']));
  });

  it('un destino no recibe objetos que no admite ni que no están en la conexión', () => {
    const s = spec();
    s.targets[1]?.objects.push({ entity: 'material', fields: ['codigo'], filters: [], mapping: [] });
    s.targets[0]?.objects.push({ entity: 'bom', fields: ['componentes'], filters: [], mapping: [] });
    expect(codes(s)).toEqual(expect.arrayContaining(['objeto_no_admitido', 'objeto_fuera_de_la_conexion']));
  });

  it('las devoluciones solo escriben en campos x_brujula_*', () => {
    const bad = { ...spec().targets[0], returns: [{ entity: 'huella', writeback: { kg_co2e: 'list_price' } }] };
    expect(connectionSpecSchema.safeParse({ ...spec(), targets: [bad] }).success).toBe(false);
  });

  it('borrador vacío: sin objetos ni destinos no se valida', () => {
    expect(codes(spec({ objects: [], targets: [] }))).toEqual(expect.arrayContaining(['sin_objetos', 'sin_destinos']));
  });

  it('el sondeo no baja de 5 minutos', () => {
    expect(connectionSpecSchema.safeParse({ ...spec(), trigger: { kind: 'poll', every_minutes: 4 } }).success).toBe(false);
    expect(connectionSpecSchema.safeParse({ ...spec(), trigger: { kind: 'poll', every_minutes: 5 } }).success).toBe(true);
  });

  it('propuestas de mapping sin revisar son un aviso, no un error', () => {
    const s = spec();
    s.targets[0]?.objects[0]?.mapping.push({ source: 'x_peso', canonical: 'peso_kg', status: 'propuesto', confidence: 70, decided_by: null });
    const f = validateSpec(s, ctx());
    expect(hasErrors(f)).toBe(false);
    expect(f.map((x) => x.code)).toContain('mapping_sin_revisar');
  });
});

describe('auditoría', () => {
  it('el hash no depende del orden de las claves', () => {
    expect(shaOf({ a: 1, b: { c: 2, d: 3 } })).toBe(shaOf({ b: { d: 3, c: 2 }, a: 1 }));
  });
  it('el diff lista solo lo que cambia y tapa lo que parezca un secreto', () => {
    const d = diff({ name: 'Norte', config: { url: 'https://a.example' }, client_secret: 'test-only-x' }, { name: 'Norte', config: { url: 'https://b.example' }, client_secret: 'test-only-y' });
    expect(d).toEqual([
      { path: 'client_secret', before: '[sustituido]', after: '[sustituido]' },
      { path: 'config.url', before: 'https://a.example', after: 'https://b.example' },
    ]);
  });
});

describe('catálogo y permisos', () => {
  it('cada tipo declara al menos un papel y un método de autenticación', () => {
    for (const t of Object.values(CONNECTOR_TYPES)) {
      expect(t.roles.length, t.id).toBeGreaterThan(0);
      expect(t.auth.length, t.id).toBeGreaterThan(0);
    }
  });
  it('el webhook genérico solo acepta https, también en local', () => {
    expect(CONNECTOR_TYPES.webhook.config(true).safeParse({ url: 'http://127.0.0.1:9000' }).success).toBe(false);
    expect(CONNECTOR_TYPES.norte.config(true).safeParse({ url: 'http://127.0.0.1:9000' }).success).toBe(true);
    expect(CONNECTOR_TYPES.norte.config(false).safeParse({ url: 'http://norte.example' }).success).toBe(false);
  });
  it('solo customer_admin edita y publica; el operador solo opera destinos; viewer, portal y plataforma nada', () => {
    expect(CONFIG_PERMISSIONS).toEqual({
      'sistemas.gestionar': ['customer_admin'],
      'conexiones.editar': ['customer_admin'],
      'conexiones.publicar': ['customer_admin'],
      'conexiones.operar': ['customer_admin', 'customer_operator'],
    });
  });
  it('todo tipo de conector tiene su ficha en el catálogo compartido, y toda ficha con plugin tiene su tipo', () => {
    for (const id of Object.keys(CONNECTOR_TYPES)) expect(CATALOG.some((e) => e.type === id), id).toBe(true);
    for (const e of CATALOG.filter((x) => x.plugin)) expect(Object.keys(CONNECTOR_TYPES), e.type).toContain(e.type);
  });
});
