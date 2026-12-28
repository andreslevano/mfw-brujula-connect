import { spawn, type ChildProcess } from 'node:child_process';
import { connect } from 'node:net';
import { resolve } from 'node:path';
import { emulatorEnv } from '../scripts/emulator-env.mjs';
import { DEV_PORTS, local, localEnv, PROJECT } from './config.js';
import { seed, STAFF } from './seed.js';
import { resetLocalDir, setupPubSub, startFakes, writeFakeSecrets, type Fakes } from './stack.js';

/**
 * `npm run dev`: emuladores, servidores falsos, los cuatro servicios, la consola y el seed.
 * Con `--check` levanta todo, comprueba que responde y termina.
 */
const check = process.argv.includes('--check');
const root = resolve(import.meta.dirname, '..');
const dir = resolve(root, '.local/dev');
const env: Record<string, string> = { ...localEnv(DEV_PORTS, dir), BRUJULA_DEMO: '1', BRUJULA_LOG_FILE: resolve(dir, 'services.log'), PARK_RETRY_MS: '15000' };
Object.assign(process.env, env);

const children: { name: string; proc: ChildProcess }[] = [];
let closing = false;

function run(name: string, cmd: string, args: string[], extra: Record<string, string> = {}, opts: { cwd?: string; quiet?: boolean } = {}): void {
  const proc = spawn(cmd, args, {
    cwd: opts.cwd ?? root,
    env: emulatorEnv({ ...env, ...extra }),
    stdio: ['ignore', opts.quiet ? 'ignore' : 'inherit', 'inherit'],
  });
  children.push({ name, proc });
  proc.on('exit', (code) => {
    if (closing) return;
    console.error(`✖ ${name} ha terminado (código ${code}). Cierro el resto.`);
    void shutdown(1);
  });
}

let fakes: Fakes | null = null;

async function shutdown(code: number): Promise<void> {
  if (closing) return;
  closing = true;
  // Los servidores falsos viven en este proceso: se cierran ya, sin esperar a los servicios, para soltar sus puertos.
  void fakes?.close().catch(() => undefined);
  const alive = children.filter((c) => c.proc.exitCode === null);
  const exits = alive.map((c) => new Promise((r) => c.proc.once('exit', r)));
  // Los emuladores al final y con SIGINT, para que cierren sus procesos Java.
  for (const { proc } of alive.reverse()) proc.kill('SIGINT');
  await Promise.race([Promise.all(exits), new Promise((r) => setTimeout(r, 15_000))]);
  process.exit(code);
}
process.on('SIGINT', () => void shutdown(0));
process.on('SIGTERM', () => void shutdown(0));

const isOpen = (port: number): Promise<boolean> =>
  new Promise((r) => {
    const s = connect({ port, host: '127.0.0.1' }, () => (s.destroy(), r(true)));
    s.on('error', () => r(false));
  });
async function waitPort(name: string, port: number, seconds = 90): Promise<void> {
  for (let i = 0; i < seconds * 5; i++) {
    if (await isOpen(port)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`${name} no responde en el puerto ${port}`);
}

async function main(): Promise<void> {
  const busy: number[] = [];
  for (const port of [8080, 8085, 9099, ...Object.values(DEV_PORTS)]) if (await isOpen(port)) busy.push(port);
  if (busy.length) throw new Error(`Puertos ocupados: ${busy.join(', ')}. Cierra lo que los usa y repite.`);

  await resetLocalDir(dir);
  console.log('▸ Emuladores de Firebase (proyecto demo-brujula)');
  run('emuladores', 'firebase', ['emulators:start', '--project', PROJECT, '--only', 'auth,firestore,pubsub,ui'], {}, { quiet: true });
  for (const [name, port] of [['Firestore', 8080], ['Pub/Sub', 8085], ['Auth', 9099]] as const) await waitPort(name, port);

  console.log('▸ Servidores falsos: Odoo, Avocat y Norte');
  await writeFakeSecrets(process.env);
  fakes = await startFakes(DEV_PORTS, { autoResults: true });

  console.log('▸ Servicios');
  for (const s of ['ingress', 'orchestrator', 'pipeline', 'erp-connector'] as const) {
    run(s, 'node', ['--import', 'tsx', `services/${s}/src/main.ts`], { PORT: String(DEV_PORTS[s]) });
  }
  for (const s of ['ingress', 'orchestrator', 'pipeline', 'erp-connector'] as const) await waitPort(s, DEV_PORTS[s]);
  await setupPubSub(DEV_PORTS);

  console.log('▸ Seed: 3 clientes de ejemplo');
  await seed(fakes, DEV_PORTS);

  // Sustituye a Cloud Scheduler.
  const jobs = [`${env.ORCHESTRATOR_URL}/jobs/retry-provisioning`, `${env.PIPELINE_URL}/jobs/retry-parked`, `${env.PIPELINE_URL}/jobs/collect-failed`, `${env.ERP_CONNECTOR_URL}/jobs/resume-loads`, `${env.ORCHESTRATOR_URL}/jobs/domains`];
  // Una llamada por trabajo cada vez: recoger fallidos abre una ventana corta en cada DLQ y no deben solaparse.
  const running = new Set<string>();
  setInterval(() => {
    for (const url of jobs) {
      if (closing || running.has(url)) continue;
      running.add(url);
      void fetch(url, { method: 'POST' }).catch(() => undefined).finally(() => running.delete(url));
    }
  }, 10_000).unref();

  console.log('▸ Consola');
  run('consola', 'next', ['dev', '-H', '127.0.0.1', '-p', String(DEV_PORTS.console)], { NODE_ENV: 'development' }, { cwd: resolve(root, 'apps/console'), quiet: check });
  await waitPort('consola', DEV_PORTS.console);

  if (check) {
    for (const s of ['ingress', 'orchestrator', 'pipeline', 'erp-connector'] as const) {
      const res = await fetch(`${local(DEV_PORTS[s])}/healthz`);
      if (!res.ok) throw new Error(`${s} responde ${res.status}`);
    }
    const res = await fetch(`${local(DEV_PORTS.console)}/api/healthz`);
    if (!res.ok) throw new Error(`la consola responde ${res.status}`);
    console.log('✔ Todo levantado y respondiendo');
    return shutdown(0);
  }
  console.log(`
Brújula Connect en local
  Consola y portal   ${local(DEV_PORTS.console)}   (platform_owner, ${STAFF.map((s) => s.role).join(', ')} y end_client_admin, sin contraseña)
  Emuladores         http://127.0.0.1:4000
  Logs               .local/dev/services.log
  Ctrl+C para cerrar todo
`);
}

main().catch((e: unknown) => {
  console.error(`✖ ${e instanceof Error ? e.message : String(e)}`);
  void shutdown(1);
});
