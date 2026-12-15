import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import { Storage } from '@google-cloud/storage';
import { BrujulaError } from './errors.js';
import type { Runtime } from './runtime.js';

/** Payloads temporales: `gs://brujula-payloads-{env}/{tenantId}/{eventId}.json` (30 días). */
export interface PayloadStore {
  put(tenantId: string, name: string, payload: unknown): Promise<string>;
  get(ref: string): Promise<unknown>;
  deleteTenant(tenantId: string): Promise<void>;
}

const safe = (s: string): string => {
  if (!/^[\w-]+$/.test(s)) throw new BrujulaError('invalid_payload_name', 'Nombre de payload no válido');
  return s;
};

export class FilePayloadStore implements PayloadStore {
  constructor(
    private readonly dir: string,
    private readonly bucket = 'brujula-payloads-local',
  ) {}
  async put(tenantId: string, name: string, payload: unknown): Promise<string> {
    const key = `${safe(tenantId)}/${safe(name)}.json`;
    const path = join(this.dir, key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(payload));
    return `gs://${this.bucket}/${key}`;
  }
  async get(ref: string): Promise<unknown> {
    const key = keyOf(ref, this.bucket);
    return JSON.parse(await readFile(join(this.dir, normalize(key)), 'utf8'));
  }
  async deleteTenant(tenantId: string): Promise<void> {
    const { rm } = await import('node:fs/promises');
    await rm(join(this.dir, safe(tenantId)), { recursive: true, force: true });
  }
}

export class GcsPayloadStore implements PayloadStore {
  constructor(
    private readonly bucket: string,
    private readonly storage = new Storage(),
  ) {}
  async put(tenantId: string, name: string, payload: unknown): Promise<string> {
    const key = `${safe(tenantId)}/${safe(name)}.json`;
    await this.storage.bucket(this.bucket).file(key).save(JSON.stringify(payload), {
      contentType: 'application/json',
      resumable: false,
    });
    return `gs://${this.bucket}/${key}`;
  }
  async get(ref: string): Promise<unknown> {
    const [data] = await this.storage.bucket(this.bucket).file(keyOf(ref, this.bucket)).download();
    return JSON.parse(data.toString('utf8'));
  }
  async deleteTenant(tenantId: string): Promise<void> {
    await this.storage.bucket(this.bucket).deleteFiles({ prefix: `${safe(tenantId)}/` });
  }
}

/** Solo acepta referencias al bucket propio: un `payload_ref` ajeno se rechaza. */
function keyOf(ref: string, bucket: string): string {
  const m = /^gs:\/\/([^/]+)\/([\w-]+\/[\w-]+\.json)$/.exec(ref);
  if (!m || m[1] !== bucket) throw new BrujulaError('invalid_payload_ref', 'payload_ref no válido', { status: 400 });
  return m[2] as string;
}

export function createPayloadStore(rt: Runtime): PayloadStore {
  return rt.isLocal
    ? new FilePayloadStore(join(rt.localDir, 'payloads'))
    : new GcsPayloadStore(`brujula-payloads-${rt.env}`);
}
