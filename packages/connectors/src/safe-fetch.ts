import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';
import { BrujulaError } from '@brujula/shared';

/**
 * La URL del Odoo la escribe el cliente: sin estas comprobaciones, Brújula podría acabar llamando a su propia red
 * interna o al servidor de metadatos (SSRF).
 */
const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv4');
}
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv6');
}

export function isBlockedAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  const ip = mapped ?? address;
  const family = isIP(ip);
  if (family === 0) return true;
  if (/^::ffff:/i.test(ip)) return true;
  return blocked.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

/** Normaliza y valida la URL. En local se admite http y 127.0.0.1 para el Odoo falso. */
export function parseOdooUrl(raw: string, allowLocal: boolean): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BrujulaError('invalid_odoo_url', 'La URL de Odoo no es válida', { status: 400 });
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new BrujulaError('invalid_odoo_url', 'La URL de Odoo no puede llevar credenciales ni parámetros', { status: 400 });
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const local = allowLocal && (host === '127.0.0.1' || host === 'localhost');
  if (!local) {
    if (url.protocol !== 'https:') throw new BrujulaError('invalid_odoo_url', 'La URL de Odoo debe usar https', { status: 400 });
    if (host === 'localhost' || (isIP(host) && isBlockedAddress(host))) {
      throw new BrujulaError('invalid_odoo_url', 'La URL de Odoo apunta a una red no permitida', { status: 400 });
    }
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/** Comprueba la IP ya resuelta al conectar, así que tampoco sirve cambiar el DNS después de validar. */
const guardedAgent = new Agent({
  connect: {
    lookup: (hostname, options, callback) => {
      dnsLookup(hostname, { ...options, all: true }, (err, addresses: LookupAddress[]) => {
        const cb = callback as (e: Error | null, a?: string | LookupAddress[], f?: number) => void;
        if (err) return cb(err);
        if (!addresses.length || addresses.some((a) => isBlockedAddress(a.address))) {
          return cb(new Error('destino en una red no permitida'));
        }
        if ((options as { all?: boolean }).all) return cb(null, addresses);
        const first = addresses[0] as LookupAddress;
        return cb(null, first.address, first.family);
      });
    },
  },
});

export interface HttpResult {
  status: number;
  text: string;
}
export type PostJson = (url: string, headers: Record<string, string>, body: string) => Promise<HttpResult>;

export function createOdooTransport(allowLocal: boolean): PostJson {
  return async (url, headers, body) => {
    const res = await undiciFetch(url, {
      method: 'POST',
      headers,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
      ...(allowLocal ? {} : { dispatcher: guardedAgent }),
    });
    return { status: res.status, text: await res.text() };
  };
}
