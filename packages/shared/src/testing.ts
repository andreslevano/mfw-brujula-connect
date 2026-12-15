// Dobles en memoria para tests unitarios.
export { MemoryBus } from './bus.js';
export { MemoryLineageStore } from './lineage.js';
export { MemorySecretStore } from './secrets.js';
import type { NonceStore } from './idempotency.js';

export class MemoryNonceStore implements NonceStore {
  private readonly seen = new Set<string>();
  async use(scope: string, nonce: string): Promise<boolean> {
    const key = `${scope}__${nonce}`;
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    return true;
  }
  async release(scope: string, nonce: string): Promise<void> {
    this.seen.delete(`${scope}__${nonce}`);
  }
}
