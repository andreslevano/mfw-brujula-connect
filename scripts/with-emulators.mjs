#!/usr/bin/env node
// Ejecuta un comando contra los emuladores de Firebase, siempre con el proyecto ficticio demo-brujula.
// Descarta JAVA_HOME si apunta a un directorio inexistente: el emulador de Pub/Sub no arranca con él.
import { spawnSync } from 'node:child_process';
import { emulatorEnv } from './emulator-env.mjs';

const command = process.argv.slice(2).join(' ');
if (!command) {
  console.error('Uso: node scripts/with-emulators.mjs "<comando>"');
  process.exit(2);
}
const result = spawnSync(
  'firebase',
  ['emulators:exec', '--project', 'demo-brujula', '--only', 'auth,firestore,pubsub', command],
  { stdio: 'inherit', env: emulatorEnv() },
);
process.exit(result.status ?? 1);
