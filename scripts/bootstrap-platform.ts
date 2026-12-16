/**
 * `npm run bootstrap:plataforma`. En prd solo lo lanza el workflow `bootstrap-plataforma`, con aprobación en el entorno
 * `prd` y su cuenta de servicio: nunca desde una sesión de desarrollo. En local lo ejecuta el seed.
 *
 * - `PLATFORM_OWNER_EMAIL`: secreto del entorno `prd`; nunca se imprime.
 * - `BORRAR_CUENTAS_ANTIGUAS=1`: borra las cuentas antiguas del nivel de proyecto (C15). Sin ella, solo las cuenta.
 */
import { createDb, IdpAdmin, loadRuntime } from '@brujula/shared';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { z } from 'zod';
import { bootstrapPlatform } from './lib/platform-bootstrap.js';

const env = z
  .object({ PLATFORM_OWNER_EMAIL: z.email('Falta PLATFORM_OWNER_EMAIL o no es un email'), BORRAR_CUENTAS_ANTIGUAS: z.enum(['0', '1', '']).default('0') })
  .safeParse(process.env);
if (!env.success) {
  // Solo el mensaje: el valor no se imprime.
  console.error(env.error.issues.map((i) => i.message).join('; '));
  process.exit(1);
}
const rt = loadRuntime();
const db = createDb(rt);
const auth = getAuth(getApps()[0] ?? initializeApp({ projectId: rt.project }));
await bootstrapPlatform(db, auth, new IdpAdmin(rt.project), {
  ownerEmail: env.data.PLATFORM_OWNER_EMAIL,
  deleteLegacy: env.data.BORRAR_CUENTAS_ANTIGUAS === '1',
  log: (line) => console.log(line),
});
await db.fs.terminate();
