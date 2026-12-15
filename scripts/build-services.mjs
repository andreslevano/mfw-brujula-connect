import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';

/** Un fichero por servicio en `services/<nombre>/dist/main.js`. Los paquetes del monorepo van dentro; los de npm, fuera. */
const root = resolve(import.meta.dirname, '..');
const only = process.argv[2];
const services = readdirSync(resolve(root, 'services'), { withFileTypes: true })
  .filter((d) => d.isDirectory() && (!only || d.name === only))
  .map((d) => d.name);
if (!services.length) throw new Error(`No existe el servicio ${only}`);

for (const s of services) {
  await build({
    entryPoints: [resolve(root, 'services', s, 'src/main.ts')],
    outfile: resolve(root, 'services', s, 'dist/main.js'),
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'esm',
    sourcemap: true,
    logLevel: 'warning',
    plugins: [{
      name: 'npm-externos',
      setup: (b) => b.onResolve({ filter: /^[^./]/ }, (a) => (a.kind === 'entry-point' || a.path.startsWith('@brujula/') ? null : { path: a.path, external: true })),
    }],
  });
  console.log(`✔ services/${s}/dist/main.js`);
}
