#!/usr/bin/env node
// Resume un plan de Terraform sin enseñar su contenido: el repositorio es público y los registros de Actions también.
//
//   terraform show -json prd.tfplan | node scripts/plan-summary.mjs [--expect <huella>] [--allow-destroy]
//
// Escribe en la salida solo los recuentos (añadir, cambiar, destruir, reemplazar), las direcciones de lo que se
// destruye o reemplaza (sin valores) y una huella SHA-256 de los cambios. Con --expect falla si la huella no coincide: así `apply` aplica exactamente lo que se aprobó, sin
// subir el fichero del plan como artefacto. Sin --allow-destroy falla si el plan destruye o reemplaza algo.
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({ options: { expect: { type: 'string' }, 'allow-destroy': { type: 'boolean', default: false } } });
const plan = JSON.parse(readFileSync(0, 'utf8'));

const stable = (v) =>
  Array.isArray(v)
    ? `[${v.map(stable).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`
      : JSON.stringify(v ?? null);

const changes = (plan.resource_changes ?? []).filter((r) => !(r.change.actions.length === 1 && ['no-op', 'read'].includes(r.change.actions[0])));
const counts = { añadir: 0, cambiar: 0, destruir: 0, reemplazar: 0 };
for (const r of changes) {
  const a = r.change.actions.join(',');
  if (a === 'create') counts.añadir++;
  else if (a === 'update') counts.cambiar++;
  else if (a === 'delete') counts.destruir++;
  else counts.reemplazar++; // delete,create o create,delete
}
const fingerprint = createHash('sha256')
  .update(stable(changes.map((r) => ({ address: r.address, actions: r.change.actions, after: r.change.after, unknown: r.change.after_unknown }))
    .sort((a, b) => (a.address < b.address ? -1 : 1))))
  .digest('hex');

const line = `Plan: ${counts.añadir} para añadir, ${counts.cambiar} para cambiar, ${counts.destruir} para destruir, ${counts.reemplazar} para reemplazar.`;
// Solo la dirección del recurso (tipo, módulo y clave), que está en el código; nunca sus atributos.
const destroyed = changes
  .filter((r) => r.change.actions.includes('delete'))
  .map((r) => `${r.change.actions.includes('create') ? 'reemplazar' : 'destruir'}: ${r.address}`)
  .sort();
console.log(line);
for (const d of destroyed) console.log(`  ${d}`);
console.log(`Huella: ${fingerprint}`);
if (process.env.GITHUB_STEP_SUMMARY) {
  const list = destroyed.length ? `\n\n${destroyed.map((d) => `- \`${d}\``).join('\n')}` : '';
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Plan de Terraform\n\n${line}${list}\n\nHuella \`${fingerprint.slice(0, 16)}\`\n`);
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `fingerprint=${fingerprint}\nchanges=${changes.length}\n`);

if (args.expect && args.expect !== fingerprint) {
  console.error('✖ El plan no coincide con el aprobado. No se aplica nada: lanza el despliegue de nuevo.');
  process.exit(1);
}
if (!args['allow-destroy'] && counts.destruir + counts.reemplazar > 0) {
  console.error('✖ El plan destruye o reemplaza recursos. Revísalo en local y, si es lo esperado, lanza el despliegue con permitir_destruir.');
  process.exit(1);
}
