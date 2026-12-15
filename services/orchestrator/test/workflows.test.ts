import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Product } from '@brujula/shared';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { LocalWorkflowLauncher, type WorkflowSteps } from '../src/workflows.js';

/** Rutas a las que llama un YAML, en orden. */
function pathsOf(file: string): string[] {
  const text = readFileSync(resolve(import.meta.dirname, '../../../workflows', file), 'utf8');
  const urls: string[] = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (node === null || typeof node !== 'object') return;
    const n = node as Record<string, unknown>;
    if (n.call === 'step') urls.push(String((n.args as { url: string }).url));
    Object.values(n).forEach(visit);
  };
  visit((parse(text) as { main: unknown }).main);
  return urls.map((u) => /"\/([a-z-]+)/.exec(u)?.[1] ?? u);
}

async function localSteps(run: (l: LocalWorkflowLauncher) => Promise<void>, fail = ''): Promise<string[]> {
  const seen: string[] = [];
  const step = (name: string) => async (): Promise<void> => {
    seen.push(name);
    if (name === fail) throw new Error('fallo de prueba');
  };
  const steps: WorkflowSteps = {
    ensureAdmin: step('ensure-admin'),
    provision: step('provision'),
    revoke: step('revoke'),
    revokeSessions: step('revoke-sessions'),
    disableErp: step('disable-erp'),
    refreshStatus: step('refresh-status'),
  };
  await run(new LocalWorkflowLauncher(steps));
  return seen;
}

const alta = { tenant_id: 'tn_a', provision: ['norte'] as Product[], revoke: ['avocat'] as Product[], trace_id: '0' };
const baja = { tenant_id: 'tn_a', revoke: ['norte'] as Product[], trace_id: '0' };

describe('workflows: los YAML y el lanzador local ejecutan los mismos pasos', () => {
  it('alta-cliente', async () => expect(await localSteps((l) => l.alta(alta))).toEqual(pathsOf('alta-cliente.yaml')));
  it('baja-cliente', async () => expect(await localSteps((l) => l.baja(baja))).toEqual(pathsOf('baja-cliente.yaml')));
  it('un paso que falla no detiene los siguientes', async () => {
    expect(await localSteps((l) => l.baja(baja), 'revoke')).toEqual(['revoke', 'revoke-sessions', 'disable-erp', 'refresh-status']);
  });
});
