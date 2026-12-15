import { readFileSync } from 'node:fs';
import { lineageRowSchema, SUBSCRIPTIONS } from '@brujula/shared';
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
    expect(jobs.length).toBe(5);
    for (const [, service, path] of jobs) expect(read(`services/${service}/src/app.ts`), path).toContain(`'${path}'`);
  });
});

describe('contraste WCAG AA de los tokens', () => {
  const { color } = json('design-system/v1/tokens.json') as { color: Record<string, Record<string, string>> };
  const lum = (hex: string): number => {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string): number => {
    const [x, y] = [lum(a), lum(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const text: [string, string][] = [
    ...['bg', 'surface', 'surface-muted'].flatMap((bg): [string, string][] => [['text', bg], ['text-muted', bg], ['danger-text', bg], ['success-text', bg], ['warning-text', bg]]),
    ['on-accent', 'accent'], ['on-action-primary', 'action-primary'], ['on-action-primary', 'action-primary-hover'], ['nav-text', 'nav'], ['nav-text', 'nav-hover'],
    ['nav-muted', 'nav'], ['on-nav-active', 'nav-active'], ['on-alert', 'alert'], ['text-inverse', 'surface-inverse'],
    ...['success', 'warning', 'danger', 'info'].map((t): [string, string] => [`${t}-text`, `${t}-subtle`]),
  ];
  it.each(Object.keys(color))('tema %s', (theme) => {
    const c = color[theme] as Record<string, string>;
    for (const [fg, bg] of text) expect(ratio(c[fg] as string, c[bg] as string), `${fg} sobre ${bg}`).toBeGreaterThanOrEqual(4.5);
    // Bordes de controles, foco y barras del gráfico: 3:1.
    for (const fg of ['border-strong', 'focus', 'chart-bar']) expect(ratio(c[fg] as string, c.surface as string), fg).toBeGreaterThanOrEqual(3);
  });
});

it('los permisos de configuración de la consola son los mismos que comprueba @brujula/config', () => {
  for (const [p, roles] of Object.entries(CONFIG_PERMISSIONS)) expect(PERMISSIONS[p as Permission], p).toEqual(roles);
  // client_admin no toca la configuración de conexiones en la v1.
  for (const roles of Object.values(CONFIG_PERMISSIONS)) expect(roles).not.toContain('client_admin');
});

it('solo mfw_admin ve datos sin enmascarar, y mfw_viewer no tiene ninguna acción', () => {
  expect(PERMISSIONS['datos.sin_enmascarar']).toEqual(['mfw_admin']);
  const viewer = Object.entries(PERMISSIONS).filter(([, roles]) => (roles as readonly string[]).includes('mfw_viewer')).map(([p]) => p);
  expect(viewer).toEqual(['consola.ver']);
});
