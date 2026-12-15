import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Entorno para lanzar los emuladores: PATH con node_modules/.bin y sin un JAVA_HOME inválido. */
export function emulatorEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  if (env.JAVA_HOME && !existsSync(join(env.JAVA_HOME, 'bin', 'java'))) delete env.JAVA_HOME;
  env.PATH = `${resolve(import.meta.dirname, '../node_modules/.bin')}:${env.PATH}`;
  return env;
}
