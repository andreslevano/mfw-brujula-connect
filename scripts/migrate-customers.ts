/**
 * Migración a la v1.4 (ADR 0026): crea el cliente MobilityForWork y pone su `customer_id` a los documentos que no lo
 * tienen. Idempotente: una segunda pasada no cambia nada.
 *
 * En local la ejecuta el seed. En prd la lanza el workflow de arranque de la plataforma (PR 2 del plan), con la cuenta
 * de servicio del despliegue y aprobación: nunca desde una sesión de desarrollo.
 * Solo imprime recuentos: ni ids ni datos.
 */
import { createDb, loadRuntime, migrateToCustomers } from '@brujula/shared';

const rt = loadRuntime();
const db = createDb(rt);
const { created, backfilled } = await migrateToCustomers(db);
const total = Object.values(backfilled).reduce((a, b) => a + b, 0);
console.log(`cliente MobilityForWork: ${created ? 'creado' : 'ya existía'}`);
for (const [name, n] of Object.entries(backfilled)) console.log(`${name}: ${n}`);
console.log(`documentos completados: ${total}`);
await db.fs.terminate();
