import { z } from 'zod';
import { BrujulaError } from './errors.js';

const runtimeSchema = z.object({
  GOOGLE_CLOUD_PROJECT: z.string().min(1).default('demo-brujula'),
  BRUJULA_ENV: z.enum(['local', 'prd']).default('local'),
  BRUJULA_LOCAL_DIR: z.string().default('.local'),
  FIRESTORE_EMULATOR_HOST: z.string().optional(),
  PUBSUB_EMULATOR_HOST: z.string().optional(),
  PORT: z.coerce.number().int().positive().optional(),
});

export interface Runtime {
  project: string;
  env: 'local' | 'prd';
  isLocal: boolean;
  localDir: string;
}

/**
 * Decide si el proceso corre en local o en prd y falla si la mezcla es peligrosa:
 * en local el proyecto tiene que ser `demo-*` y usar emuladores; en prd, ninguna de las dos cosas.
 */
export function loadRuntime(env: NodeJS.ProcessEnv = process.env): Runtime {
  const c = runtimeSchema.parse(env);
  const demo = c.GOOGLE_CLOUD_PROJECT.startsWith('demo-');
  const emulated = Boolean(c.FIRESTORE_EMULATOR_HOST ?? c.PUBSUB_EMULATOR_HOST);
  if (c.BRUJULA_ENV === 'local') {
    if (!demo) throw new BrujulaError('unsafe_runtime', 'En local el proyecto debe empezar por "demo-"');
    if (!c.FIRESTORE_EMULATOR_HOST || !c.PUBSUB_EMULATOR_HOST) {
      throw new BrujulaError('unsafe_runtime', 'En local hacen falta los emuladores de Firestore y Pub/Sub');
    }
  } else if (demo || emulated) {
    throw new BrujulaError('unsafe_runtime', 'BRUJULA_ENV=prd no admite emuladores ni proyectos "demo-"');
  }
  return {
    project: c.GOOGLE_CLOUD_PROJECT,
    env: c.BRUJULA_ENV,
    isLocal: c.BRUJULA_ENV === 'local',
    localDir: c.BRUJULA_LOCAL_DIR,
  };
}

/**
 * URL de un sistema externo que puede no estar configurado todavía. Vacía o ausente: `undefined`,
 * y la conexión queda desactivada en lugar de impedir el arranque del servicio.
 */
export const optionalUrl = z.preprocess((v) => (v === '' ? undefined : v), z.url().optional());
