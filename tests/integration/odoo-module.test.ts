import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { FAKE, local, TEST_PORTS } from '../../dev/config.js';
import { startPlatform, type Platform } from './harness.js';

let p: Platform;
beforeAll(async () => {
  p = await startPlatform();
});
afterAll(() => p.stop());

/** Firma con el Python real del módulo Odoo y envía el resultado tal cual al `ingress` real. */
function signWithPython(secret: string): { body: string; headers: Record<string, string> } {
  const code = `import json,sys
from firma import cuerpo, cabeceras
b = cuerpo("res.partner", 77, "2026-12-13 10:24:08", "write")
print(json.dumps({"body": b.decode(), "headers": cabeceras(sys.argv[1], b)}))`;
  const out = execFileSync('python3', ['-c', code, secret], {
    encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONPATH: resolve('integrations/odoo/brujula_connector') },
  });
  return JSON.parse(out) as { body: string; headers: Record<string, string> };
}
const post = (n: { body: string; headers: Record<string, string> }): Promise<Response> =>
  fetch(`${local(TEST_PORTS.ingress)}/hooks/odoo-mfw`, { method: 'POST', body: n.body, headers: n.headers });

it('el aviso firmado por el módulo Odoo pasa la verificación de ingress', async () => {
  const signed = signWithPython(FAKE.odooMfwHmac);
  expect((await post(signed)).status).toBe(202);
  expect((await post(signed)).status).toBe(409);
  expect((await post(signWithPython('test-only-otro-secreto'))).status).toBe(401);
});
