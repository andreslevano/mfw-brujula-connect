import type { Db } from '@brujula/shared';
import { z } from 'zod';

/**
 * Sistemas de origen configurados por cada cliente (plan, PR 7). De aquí salen el cliente, el cliente final y las
 * firmas válidas de `/hooks/source/{id}`: nunca del cuerpo del aviso.
 */
export interface Source {
  customer_id: string;
  tenant_id: string;
  type: string;
  /** La firma vigente y, durante el solape de 24 horas tras rotar, la anterior. */
  secret_refs: string[];
}

const systemDoc = z.object({
  type: z.string(),
  status: z.string(),
  owner: z.object({ customer_id: z.string(), tenant_id: z.string().nullable() }),
  webhook: z
    .object({ secret_ref: z.string(), previous_ref: z.string().nullable(), previous_until: z.string().nullable() })
    .nullable()
    .optional(),
});

export const SYSTEM_ID = /^sys_[a-z0-9]{12}$/;

export class SourceRegistry {
  private readonly cache = new Map<string, { value: Source | null; until: number }>();
  constructor(
    private readonly fs: Db['fs'],
    private readonly ttlMs = 30_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** `null` si no existe, no está activo, no es de un cliente final o aún no tiene firma. */
  async get(id: string): Promise<Source | null> {
    if (!SYSTEM_ID.test(id)) return null;
    const hit = this.cache.get(id);
    if (hit && hit.until > this.now()) return this.withOverlap(hit.value);
    const parsed = systemDoc.safeParse((await this.fs.collection('systems').doc(id).get()).data());
    let value: Source | null = null;
    if (parsed.success && parsed.data.status === 'activo' && parsed.data.owner.tenant_id && parsed.data.webhook) {
      const w = parsed.data.webhook;
      value = {
        customer_id: parsed.data.owner.customer_id,
        tenant_id: parsed.data.owner.tenant_id,
        type: parsed.data.type,
        secret_refs: [w.secret_ref, ...(w.previous_ref && w.previous_until ? [`${w.previous_ref}|${w.previous_until}`] : [])],
      };
    }
    this.cache.set(id, { value, until: this.now() + this.ttlMs });
    return this.withOverlap(value);
  }

  /** La firma anterior solo vale hasta `previous_until`, aunque el job que la revoca aún no haya pasado. */
  private withOverlap(s: Source | null): Source | null {
    if (!s) return null;
    const refs = s.secret_refs.flatMap((r) => {
      const [name, until] = r.split('|');
      return !until || Date.parse(until) > this.now() ? [name as string] : [];
    });
    return { ...s, secret_refs: refs };
  }
}
