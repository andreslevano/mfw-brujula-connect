import type { Firestore } from '@google-cloud/firestore';
import { connectionSchema, targetStateSchema, versionSchema, type Connection, type ConnectionSpec } from './schema.js';

/** Lo que corre de una conexión: su versión publicada y qué destinos están activos. */
export interface PublishedConnection {
  connection_id: string;
  customer_id: string;
  tenant_id: string | null;
  source_system_id: string;
  version: number;
  spec: ConnectionSpec;
  /** Destinos desactivados por un operador. Por defecto, todos activos. */
  disabled_targets: string[];
}

/**
 * Lectura de la configuración que corre (ADR 0021): solo versiones publicadas de conexiones no desactivadas.
 * Los borradores y las versiones validadas sin publicar no se devuelven nunca. La caché e invalidación por
 * `config_epoch` llegan con el runtime (PR 6); esto es la lectura directa que la envuelve.
 */
export class PublishedConfigReader {
  constructor(private readonly fs: Firestore) {}

  async forTenant(tenantId: string): Promise<PublishedConnection[]> {
    const snaps = await this.fs.collection('connections').where('tenant_id', '==', tenantId).get();
    const out: PublishedConnection[] = [];
    for (const s of snaps.docs) {
      const c = connectionSchema.parse(s.data());
      const p = await this.load(s.id, c, c.published_version);
      if (p) out.push(p);
    }
    return out;
  }

  /** Versión fijada por un evento en vuelo: se procesa con la versión con la que entró, si sigue siendo válida. */
  async pinned(connectionId: string, version: number): Promise<PublishedConnection | null> {
    const snap = await this.fs.collection('connections').doc(connectionId).get();
    if (!snap.exists) return null;
    return this.load(connectionId, connectionSchema.parse(snap.data()), version, true);
  }

  private async load(id: string, c: Connection, n: number | null, allowReplaced = false): Promise<PublishedConnection | null> {
    if (c.status === 'desactivada' || n === null) return null;
    const ref = this.fs.collection('connections').doc(id);
    const vs = await ref.collection('versions').doc(String(n)).get();
    if (!vs.exists) return null;
    const v = versionSchema.parse(vs.data());
    // Una versión sustituida solo vale para terminar un evento que entró con ella.
    if (!(v.state === 'publicada' || (allowReplaced && v.state === 'sustituida' && v.published))) return null;
    const targets = await ref.collection('targets').get();
    const disabled = targets.docs.filter((t) => !targetStateSchema.parse(t.data()).enabled).map((t) => t.id);
    return { connection_id: id, customer_id: c.customer_id, tenant_id: c.tenant_id, source_system_id: c.source_system_id, version: v.n, spec: v.spec, disabled_targets: disabled };
  }
}
