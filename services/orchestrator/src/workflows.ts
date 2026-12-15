import { GoogleAuth } from 'google-auth-library';
import type { Product } from '@brujula/shared';

export interface AltaInput {
  tenant_id: string;
  provision: Product[];
  revoke: Product[];
  trace_id: string;
}
export interface BajaInput {
  tenant_id: string;
  revoke: Product[];
  trace_id: string;
}

/** Lanza `workflows/alta-cliente.yaml` y `workflows/baja-cliente.yaml`. */
export interface WorkflowLauncher {
  alta(input: AltaInput): Promise<void>;
  baja(input: BajaInput): Promise<void>;
}

export class CloudWorkflowLauncher implements WorkflowLauncher {
  private readonly auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  constructor(
    private readonly project: string,
    private readonly location: string,
  ) {}
  private async run(name: string, argument: unknown): Promise<void> {
    await this.auth.request({
      method: 'POST',
      url: `https://workflowexecutions.googleapis.com/v1/projects/${this.project}/locations/${this.location}/workflows/${name}/executions`,
      data: { argument: JSON.stringify(argument) },
    });
  }
  alta(input: AltaInput): Promise<void> {
    return this.run('alta-cliente', input);
  }
  baja(input: BajaInput): Promise<void> {
    return this.run('baja-cliente', input);
  }
}

export interface WorkflowSteps {
  ensureAdmin(tenantId: string, traceId: string): Promise<void>;
  provision(tenantId: string, product: Product, traceId: string): Promise<unknown>;
  revoke(tenantId: string, product: Product, traceId: string): Promise<unknown>;
  revokeSessions(tenantId: string, traceId: string): Promise<void>;
  disableErp(tenantId: string, traceId: string): Promise<void>;
  refreshStatus(tenantId: string): Promise<unknown>;
}

/**
 * Cloud Workflows no tiene emulador: en local se ejecutan los mismos pasos, en el mismo orden, dentro del proceso.
 * `workflows.test.ts` comprueba que los YAML llaman exactamente a estos pasos.
 */
export class LocalWorkflowLauncher implements WorkflowLauncher {
  constructor(private readonly steps: WorkflowSteps) {}
  async alta({ tenant_id, provision, revoke, trace_id }: AltaInput): Promise<void> {
    await Promise.allSettled([this.steps.ensureAdmin(tenant_id, trace_id)]);
    await Promise.allSettled(provision.map((p) => this.steps.provision(tenant_id, p, trace_id)));
    await Promise.allSettled(revoke.map((p) => this.steps.revoke(tenant_id, p, trace_id)));
    await this.steps.refreshStatus(tenant_id);
  }
  async baja({ tenant_id, revoke, trace_id }: BajaInput): Promise<void> {
    await Promise.allSettled(revoke.map((p) => this.steps.revoke(tenant_id, p, trace_id)));
    await Promise.allSettled([this.steps.revokeSessions(tenant_id, trace_id)]);
    await Promise.allSettled([this.steps.disableErp(tenant_id, trace_id)]);
    await this.steps.refreshStatus(tenant_id);
  }
}
