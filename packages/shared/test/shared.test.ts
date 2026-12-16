import { describe, expect, it } from 'vitest';
import {
  aggregateStatus,
  buildEnvelope,
  canTransition,
  createLogger,
  envelopeSchema,
  INLINE_PAYLOAD_LIMIT,
  loadRuntime,
  maskSample,
  OAuthTokenProvider,
  offloadPayload,
  orderingKeyOf,
  PROVISION_STATES,
  retryDelayMs,
  sign,
  slugify,
  type ProvisionState,
} from '../src/index.js';
import { MemorySecretStore } from '../src/testing.js';

const base = {
  event_type: 'data.material.changed',
  tenant_id: 'tn_agricola-los-andes',
  object: 'material',
  object_key: 'MAT-UVA-0007',
  version: 42,
  origin: 'erp' as const,
  payload: { a: 1 },
  customer_id: 'cus_mobilityforwork',
};

describe('sobre de evento', () => {
  it('construye un sobre válido con ids y trazas', () => {
    const e = buildEnvelope(base);
    expect(envelopeSchema.parse(e)).toEqual(e);
    expect(e.event_id).toMatch(/^evt_[0-9A-Z]{26}$/);
    expect(e.trace_id).toHaveLength(32);
  });
  it('acepta el ejemplo de la definición y rechaza tenant u origen no válidos', () => {
    const e = buildEnvelope({ ...base, event_id: 'evt_01JF3Z8Q9K2M4N6P8R0S', trace_id: '4bf92f3577b34da6a3ce929d0e0e4736' });
    expect(e.event_id).toBe('evt_01JF3Z8Q9K2M4N6P8R0S');
    expect(() => buildEnvelope({ ...base, tenant_id: 'otro' })).toThrow();
    expect(() => buildEnvelope({ ...base, origin: 'product:inventado' as never })).toThrow();
  });
  it('un payload de 64 KB o más viaja por referencia', async () => {
    const stored: unknown[] = [];
    const store = { put: async (_t: string, _n: string, p: unknown) => (stored.push(p), 'gs://b/t/e.json') } as never;
    const big = buildEnvelope({ ...base, payload: { x: 'x'.repeat(INLINE_PAYLOAD_LIMIT) } });
    const out = await offloadPayload(big, store);
    expect(out.payload).toBeUndefined();
    expect(out.payload_ref).toBe('gs://b/t/e.json');
    expect(stored).toHaveLength(1);
    const small = buildEnvelope(base);
    expect(await offloadPayload(small, store)).toBe(small);
  });
  it('claves de orden según la tabla de topics', () => {
    const e = { tenant_id: 'tn_a', object: 'material', object_key: 'K' };
    expect(orderingKeyOf('control.cliente', e)).toBe('tn_a');
    expect(orderingKeyOf('data.erp.changed', e)).toBe('tn_a:material:K');
    expect(orderingKeyOf('data.material', e)).toBe('tn_a:K');
  });
});

describe('HMAC', () => {
  it('coincide con un vector calculado con openssl', () => {
    // printf '1765621448.00000000-0000-4000-8000-000000000000.{}' | openssl dgst -sha256 -hmac test-only-secret
    expect(sign('test-only-secret', '1765621448', '00000000-0000-4000-8000-000000000000', '{}')).toBe(
      '83ecf5ae278165a73db0380b6b3129995f015b62dc575487c48812e9ee3cc859',
    );
  });
});

describe('máquina de estados de provisión', () => {
  it('recorre los caminos de la sección 5.2', () => {
    const path = (...s: ProvisionState[]): boolean => s.slice(1).every((to, i) => canTransition(s[i] as ProvisionState, to));
    expect(path('pendiente', 'en_curso', 'activo', 'revocando', 'revocado')).toBe(true);
    expect(path('pendiente', 'en_curso', 'error', 'reintentando', 'activo')).toBe(true);
    expect(path('error', 'reintentando', 'fallido', 'reintentando')).toBe(true);
    expect(path('pendiente_manual', 'activo')).toBe(true);
  });
  it('rechaza atajos', () => {
    expect(canTransition('pendiente', 'activo')).toBe(false);
    expect(canTransition('activo', 'revocado')).toBe(false);
    expect(canTransition('revocado', 'activo')).toBe(false);
    expect(canTransition('fallido', 'activo')).toBe(false);
    for (const s of PROVISION_STATES) expect(canTransition(s, s)).toBe(false);
  });
  it('backoff exponencial con tope de 30 min', () => {
    expect([1, 2, 3, 10].map(retryDelayMs)).toEqual([60_000, 120_000, 240_000, 1_800_000]);
  });
  it('estado agregado del cliente', () => {
    const agg = (states: ProvisionState[], o: Partial<Parameters<typeof aggregateStatus>[0]> = {}) =>
      aggregateStatus({ leaving: false, needsErpData: true, loadStatuses: ['completada'], provisioning: states.map((state) => ({ state })), ...o });
    expect(agg(['activo', 'activo'])).toBe('activo');
    expect(agg(['activo', 'pendiente_manual'])).toBe('activo');
    expect(agg(['activo', 'error'])).toBe('provision_parcial');
    expect(agg(['activo'], { loadStatuses: ['en_curso'] })).toBe('carga_inicial');
    expect(agg(['activo'], { loadStatuses: [], needsErpData: false })).toBe('activo');
    expect(agg(['revocando', 'revocado'], { leaving: true })).toBe('baja_en_curso');
    expect(agg(['revocado'], { leaving: true })).toBe('baja_completada');
  });
});

describe('enmascarado del logger', () => {
  const capture = (fn: (l: ReturnType<typeof createLogger>) => void): string => {
    let out = '';
    fn(createLogger('test', { write: (s: string) => void (out += s) }));
    return out;
  };
  it('oculta secretos por nombre de campo y por patrón', () => {
    const jwt = `${'eyJ'}hbGciOiJub25lIn0.${'eyJ'}zdWIiOiJ0ZXN0In0.firma-falsa`;
    const out = capture((l) =>
      l.info(
        { api_key: 'test-only-secret', headers: { Authorization: 'Bearer test-only-token' }, nested: { client_secret: 'test-only-secret' }, nota: jwt },
        'llamada con Authorization: Bearer test-only-token y api_key=valor-falso',
      ),
    );
    for (const leak of ['test-only', jwt, 'valor-falso']) expect(out).not.toContain(leak);
  });
  it('oculta PII y datos comerciales, y conserva lo operativo', () => {
    const out = capture((l) =>
      l.info({ tenant_id: 'tn_a', trace_id: 'abc', secret_ref: 'erp-tn_a-api-key', contacto_email: 'ana@cliente.example', id_fiscal: 'B99000123', precio: 12 }, 'aviso a ana@cliente.example'),
    );
    for (const leak of ['ana@', 'B99000123', '"precio":12']) expect(out).not.toContain(leak);
    expect(JSON.parse(out)).toMatchObject({ severity: 'INFO', tenant_id: 'tn_a', secret_ref: 'erp-tn_a-api-key' });
  });
  it('oculta secretos dentro de errores', () => {
    const out = capture((l) => l.error({ err: new Error('fallo con password=valor-falso') }, 'x'));
    expect(out).not.toContain('valor-falso');
    const bare = capture((l) => l.error(new Error('fallo con password=valor-falso')));
    expect(bare).not.toContain('valor-falso');
  });
  it('los ejemplos para el Mapper IA no conservan el valor', () => {
    expect(maskSample({ a: 'Café 12', b: 3.5, c: [1, 'PE'] })).toEqual({ a: 'Xxxx 99', b: 0.1, c: [0, 'XX'] });
  });
});

describe('arranque seguro', () => {
  const emu = { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080', PUBSUB_EMULATOR_HOST: '127.0.0.1:8085' };
  it('local exige proyecto demo- y emuladores; prd los prohíbe', () => {
    expect(loadRuntime({ ...emu, GOOGLE_CLOUD_PROJECT: 'demo-brujula' }).isLocal).toBe(true);
    expect(() => loadRuntime({ ...emu, GOOGLE_CLOUD_PROJECT: 'brujula-mfw' })).toThrow();
    expect(() => loadRuntime({ GOOGLE_CLOUD_PROJECT: 'demo-brujula' })).toThrow();
    expect(() => loadRuntime({ ...emu, BRUJULA_ENV: 'prd', GOOGLE_CLOUD_PROJECT: 'brujula-mfw' })).toThrow();
    expect(loadRuntime({ BRUJULA_ENV: 'prd', GOOGLE_CLOUD_PROJECT: 'brujula-mfw' }).isLocal).toBe(false);
  });
});

describe('tokens OAuth2', () => {
  it('pide un scope por token, lo reutiliza y lo renueva antes de caducar', async () => {
    const secrets = new MemorySecretStore();
    await secrets.set('oauth-client-norte', JSON.stringify({ client_id: 'brujula', client_secret: 'test-only-secret' }));
    let now = 0;
    const scopes: (string | null)[] = [];
    const fetchFn = (async (_u: string, init: RequestInit) => {
      scopes.push((init.body as URLSearchParams).get('scope'));
      return Response.json({ access_token: `t${scopes.length}`, token_type: 'Bearer', expires_in: 3600 });
    }) as typeof fetch;
    const p = new OAuthTokenProvider(secrets, { norte: 'http://norte' }, fetchFn, () => now);
    expect(await p.token('norte', 'data:write')).toBe('t1');
    expect(await p.token('norte', 'data:write')).toBe('t1');
    expect(await p.token('norte', 'data:read')).toBe('t2');
    now = 14.6 * 60_000; // aunque el producto diga 1 h, nunca se usa más de 15 min
    expect(await p.token('norte', 'data:write')).toBe('t3');
    expect(scopes).toEqual(['data:write', 'data:read', 'data:write']);
  });
  it('un secreto mal formado no aparece en el error', async () => {
    const secrets = new MemorySecretStore();
    await secrets.set('oauth-client-norte', 'test-only-secret');
    await expect(new OAuthTokenProvider(secrets, { norte: 'http://norte' }).token('norte', 'data:read')).rejects.toThrow(
      /^El secreto OAuth de norte no tiene el formato esperado$/,
    );
  });
});

describe('slug del tenant', () => {
  it.each([
    ['Agrícola Los Andes S.A.', 'agricola-los-andes'],
    ['Envases Ibéricos S.L.', 'envases-ibericos'],
    ['Café Altura S.A.C.', 'cafe-altura'],
    ['***', 'cliente'],
  ])('%s → %s', (name, slug) => expect(slugify(name)).toBe(slug));
});

describe('optionalUrl', () => {
  it('vacía o ausente desactiva la conexión; una URL mal formada sigue siendo un error', async () => {
    const { optionalUrl } = await import('../src/runtime.js');
    expect(optionalUrl.parse('')).toBeUndefined();
    expect(optionalUrl.parse(undefined)).toBeUndefined();
    expect(optionalUrl.parse('https://odoo.test-only.example')).toBe('https://odoo.test-only.example');
    expect(() => optionalUrl.parse('no-es-una-url')).toThrow();
  });
});
