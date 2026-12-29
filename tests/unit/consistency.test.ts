import { readFileSync } from 'node:fs';
import { accessEventSchema, lineageRowSchema, SUBSCRIPTIONS } from '@brujula/shared';
import { describe, expect, it } from 'vitest';
import { CONFIG_PERMISSIONS, configChangeSchema } from '@brujula/config';
import { PERMISSIONS, type Permission } from '../../apps/console/src/lib/permissions.js';

const read = (p: string): string => readFileSync(p, 'utf8');
const json = (p: string): unknown => JSON.parse(read(p));

describe('Terraform y código dicen lo mismo', () => {
  it('topics y consumidores', () => expect(json('infra/terraform/modules/pubsub-topics/topics.json')).toEqual(SUBSCRIPTIONS));
  it('columnas de lineage', () => {
    const cols = json('infra/terraform/modules/bigquery/lineage.schema.json') as { name: string; mode: string }[];
    expect(cols.map((c) => c.name)).toEqual(Object.keys(lineageRowSchema.shape));
    for (const c of cols) expect(c.mode === 'NULLABLE', c.name).toBe(lineageRowSchema.shape[c.name as 'ts'].safeParse(null).success);
  });
  it('columnas de config_changes', () => {
    const access = json('infra/terraform/modules/bigquery/access_events.schema.json') as { name: string; mode: string }[];
    expect(access.map((c) => c.name)).toEqual(Object.keys(accessEventSchema.shape));
    for (const c of access) expect(c.mode === 'NULLABLE', c.name).toBe(accessEventSchema.shape[c.name as 'ts'].safeParse(null).success);
    const cols = json('infra/terraform/modules/bigquery/config_changes.schema.json') as { name: string; mode: string }[];
    expect(cols.map((c) => c.name)).toEqual(Object.keys(configChangeSchema.shape));
    for (const c of cols) expect(c.mode === 'NULLABLE', c.name).toBe(configChangeSchema.shape[c.name as 'ts'].safeParse(null).success);
  });
  it('etiquetas de alerta', () => {
    const type = /export type AlertLabel =([^;]+);/.exec(read('packages/shared/src/domain.ts'))?.[1] ?? '';
    const labels = [...type.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    const block = /alerts = \{([^}]+)\}/.exec(read('infra/terraform/modules/monitoring/main.tf'))?.[1] ?? '';
    expect([...block.matchAll(/^\s+([a-z_]+)\s+=/gm)].map((m) => m[1]).sort()).toEqual(labels.sort());
  });
  it('jobs programados que existen en los servicios', () => {
    const tf = read('infra/terraform/modules/scheduler/main.tf');
    const jobs = [...tf.matchAll(/service = "([\w-]+)", path = "([^"]+)"/g)];
    expect(jobs.length).toBe(8);
    for (const [, service, path] of jobs) expect(read(`services/${service}/src/app.ts`), path).toContain(`'${path}'`);
  });
});

describe('contraste WCAG 2.2 AA de los tokens del export (design-system/v1/claude-design)', () => {
  type Token = { name: string; value: Record<'light' | 'dark', string>; usage: string };
  const { color } = json('design-system/v1/claude-design/tokens.json') as { color: { tokens: Token[] } };
  const tok = new Map(color.tokens.map((t) => [t.name, t]));
  const soft = color.tokens.filter((t) => t.name.endsWith('-soft')).map((t) => t.name);
  const lum = (hex: string): number => {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string): number => {
    const [x, y] = [lum(a), lum(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  /** Cada nota de uso nombra los fondos sobre los que va el token: "Texto sobre `bg`, `tint` y `ok-soft`". */
  const pairs = color.tokens.flatMap((t): [string, string, number][] => {
    if (/nunca texto|solo gráfico/i.test(t.usage)) return [];
    const sentence = /[^.]*\bsobre\b[^.]*/i.exec(t.usage)?.[0] ?? '';
    const backgrounds = [...sentence.matchAll(/`([^`]+)`/g)].flatMap(([, n]) => (n === '*-soft' ? soft : [n as string])).filter((n) => tok.has(n));
    // Bordes de controles: 3:1 (WCAG 1.4.11). Texto: 4,5:1.
    const min = /^borde/i.test(t.usage) ? 3 : 4.5;
    return backgrounds.map((bg): [string, string, number] => [t.name, bg, min]);
  });
  // Anillo de foco sobre todas las superficies, y `activo` como foco en la navegación.
  const focus: [string, string, number][] = [
    ...['bg', 'bg-subtle', 'tint'].map((bg): [string, string, number] => ['focus', bg, 3]),
    ['activo', 'side', 3],
  ];

  it('las notas de uso producen las parejas esperadas', () => {
    expect(pairs.length).toBeGreaterThanOrEqual(45);
    expect(pairs).toContainEqual(['ink', 'bg', 4.5]);
    expect(pairs).toContainEqual(['line-strong', 'bg', 3]);
  });
  it.each(['light', 'dark'] as const)('tema %s', (theme) => {
    for (const [fg, bg, min] of [...pairs, ...focus]) {
      const [a, b] = [tok.get(fg)?.value[theme] as string, tok.get(bg)?.value[theme] as string];
      expect(ratio(a, b), `${fg} sobre ${bg}`).toBeGreaterThanOrEqual(min);
    }
  });
  it('coral, la excepción conocida, nunca es texto: solo fondo con `on-coral`', () => {
    expect(ratio(tok.get('on-coral')?.value.light as string, tok.get('coral')?.value.light as string)).toBeGreaterThanOrEqual(4.5);
  });
});

it('los permisos de configuración de la consola son los mismos que comprueba @brujula/config', () => {
  for (const [p, roles] of Object.entries(CONFIG_PERMISSIONS)) expect(PERMISSIONS[p as Permission], p).toEqual(roles);
  // Ni el portal ni la plataforma tocan la configuración de un cliente.
  for (const roles of Object.values(CONFIG_PERMISSIONS)) for (const r of ['end_client_admin', 'platform_owner', 'platform_support']) expect(roles).not.toContain(r);
});

it('solo customer_admin ve datos sin enmascarar, y customer_viewer no tiene ninguna acción', () => {
  expect(PERMISSIONS['datos.sin_enmascarar']).toEqual(['customer_admin']);
  const viewer = Object.entries(PERMISSIONS).filter(([, roles]) => (roles as readonly string[]).includes('customer_viewer')).map(([p]) => p);
  expect(viewer).toEqual(['consola.ver']);
});
