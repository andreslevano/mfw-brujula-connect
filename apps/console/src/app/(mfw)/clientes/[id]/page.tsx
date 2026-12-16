import { tenantIdSchema, PRODUCT_LABEL } from '@brujula/shared/domain';
import clsx from 'clsx';
import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { ErpFacts } from '@/components/erp-facts';
import { History } from '@/components/history';
import { LoadReport } from '@/components/load-report';
import { QuarantineList } from '@/components/quarantine-list';
import { Card, Code, Empty, Facts, Field, inputClass, PageHead, Pill, Table } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { ProvisionPill, TenantPill } from '@/components/ui/status';
import { retryProvision, rotateErp, runInitialLoad, testErp } from '@/lib/actions';
import { getErpConnection, getTenant, listUsers, openQuarantine, type TenantRow } from '@/lib/data';
import { fmtDateTime, fmtNumber, maskEmail } from '@/lib/format';
import { can } from '@/lib/permissions';
import { services } from '@/lib/server';
import { requireCustomer, type CustomerSession } from '@/lib/session';

export const metadata: Metadata = { title: 'Ficha de cliente' };

const TABS = { provision: 'Provisión', erp: 'Conexión ERP', datos: 'Datos y calidad', usuarios: 'Usuarios', historial: 'Historial' } as const;
type Tab = keyof typeof TABS;

export default async function Ficha({ params, searchParams }: { params: { id: string }; searchParams: { tab?: string } }) {
  const session = await requireCustomer();
  const id = tenantIdSchema.safeParse(decodeURIComponent(params.id));
  const tenant = id.success ? await getTenant(session.customerId, id.data) : null;
  if (!tenant) notFound();
  const tab: Tab = searchParams.tab && searchParams.tab in TABS ? (searchParams.tab as Tab) : 'provision';
  return (
    <>
      <p className="mb-3 text-secondary"><Link href="/clientes" className="underline underline-offset-4">Clientes</Link> / {tenant.name}</p>
      <PageHead title={tenant.name}><TenantPill status={tenant.status} /></PageHead>
      <nav aria-label="Secciones de la ficha" className="mb-6 flex gap-1 overflow-x-auto border-b border-border">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <Link key={t} href={`/clientes/${tenant.id}?tab=${t}`} scroll={false} aria-current={t === tab ? 'page' : undefined} className={clsx('whitespace-nowrap border-b-2 px-3 py-2.5 font-medium', t === tab ? 'border-text text-text' : 'border-transparent text-text-muted hover:text-text')}>
            {TABS[t]}
          </Link>
        ))}
      </nav>
      <Panel tab={tab} tenant={tenant} session={session} />
    </>
  );
}

async function Panel({ tab, tenant, session }: { tab: Tab; tenant: TenantRow; session: CustomerSession }) {
  if (tab === 'erp') return <Erp tenant={tenant} session={session} />;
  if (tab === 'datos') return <Datos tenant={tenant} session={session} />;
  if (tab === 'usuarios') return <Usuarios tenant={tenant} session={session} />;
  if (tab === 'historial') {
    const rows = await services().lineage.query({ tenantId: tenant.id, excludeActions: ['qaqc', 'entrega', 'enrutado', 'recepcion', 'lectura_erp'], limit: 200 });
    return <History rows={rows} role={session.role} />;
  }
  return <Provision tenant={tenant} session={session} />;
}

function Provision({ tenant, session }: { tenant: TenantRow; session: CustomerSession }) {
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card title="Productos contratados">
        <Table
          caption="Estado de provisión"
          rows={tenant.provisioning}
          rowKey={(p) => p.product}
          empty="Sin productos contratados."
          columns={[
            { head: 'Producto', cell: (p) => <strong>{PRODUCT_LABEL[p.product]}</strong> },
            { head: 'Estado', cell: (p) => <><ProvisionPill state={p.state} />{p.last_error && p.state !== 'activo' && <p className="mt-1 text-secondary text-danger-text">{p.last_error}</p>}</> },
            { head: 'ID en el producto', cell: (p) => (p.product_tenant_id ? <Code>{p.product_tenant_id}</Code> : '—') },
            { head: 'Intentos', num: true, cell: (p) => fmtNumber(p.attempts) },
            { head: 'Actualizado', cell: (p) => fmtDateTime(p.updated_at) },
            {
              head: 'Acción',
              cell: (p) => ['error', 'fallido', 'reintentando'].includes(p.state) && can(session.role, 'provision.reintentar')
                ? <ActionForm action={retryProvision} label="Reintentar" hidden={{ tenant: tenant.id, product: p.product }} />
                : p.state === 'pendiente_manual' ? <Link href="/tareas" className="underline underline-offset-4">Ver tarea</Link> : '—',
            },
          ]}
        />
      </Card>
      <Card title="Datos del cliente" tint>
        <Facts
          items={[
            ['Identificador', <Code key="i">{tenant.id}</Code>],
            ['Identificador fiscal', can(session.role, 'datos.sin_enmascarar') ? tenant.tax_id : `•••${tenant.tax_id.slice(-3)}`],
            ['País', tenant.country],
            ['Administrador', maskEmail(session.role, tenant.admin_email)],
            ['Alta', fmtDateTime(tenant.created_at)],
            ...(tenant.baja_started_at ? [['Baja solicitada', fmtDateTime(tenant.baja_started_at)] as [string, string]] : []),
          ]}
        />
      </Card>
    </div>
  );
}

async function Erp({ tenant, session }: { tenant: TenantRow; session: CustomerSession }) {
  const erp = await getErpConnection(session.customerId, tenant.id);
  if (!erp) return <Empty>El cliente aún no ha conectado su ERP. Lo hace su administrador desde el portal.</Empty>;
  const hidden = { tenant: tenant.id };
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Credencial de Odoo"><ErpFacts erp={erp} /></Card>
      {erp.status !== 'revocado' && can(session.role, 'erp.probar') && (
        <Card title="Acciones" tint>
          <div className="flex flex-wrap gap-4">
            <ActionForm action={testErp} label="Probar conexión" hidden={hidden} />
            <ActionForm action={runInitialLoad} label="Repetir carga inicial" hidden={hidden} confirm={{ title: 'Repetir la carga inicial', body: `Se volverán a leer todos los maestros de ${tenant.name}. Lo que no haya cambiado no se reenvía.` }} />
            {can(session.role, 'erp.rotar') && (
              <ActionForm action={rotateErp} label="Rotar clave" hidden={hidden} confirm={{ title: 'Rotar la clave del ERP', body: 'La clave actual deja de usarse en cuanto la nueva funcione.' }}>
                <Field id="api_key" label="Clave nueva (opcional)" hint="Déjalo vacío para que Odoo genere una.">
                  <input id="api_key" name="api_key" type="password" autoComplete="off" aria-describedby="api_key-hint" className={inputClass} />
                </Field>
              </ActionForm>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}

async function Datos({ tenant, session }: { tenant: TenantRow; session: CustomerSession }) {
  const quarantine = await openQuarantine(session.customerId, tenant.id);
  return (
    <div className="grid gap-5">
      <Card title="Última carga inicial" tint>
        {tenant.lastLoad ? <LoadReport load={tenant.lastLoad} /> : <p className="text-text-muted">Arranca cuando el cliente conecta su ERP.</p>}
      </Card>
      <Card title="Registros en cuarentena"><QuarantineList rows={quarantine} role={session.role} /></Card>
    </div>
  );
}

async function Usuarios({ tenant, session }: { tenant: TenantRow; session: CustomerSession }) {
  const h = headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('x-forwarded-host') ?? h.get('host')}`;
  return (
    <div className="grid gap-5">
      {tenant.idp_tenant_id && (
        <Card title="Entrada al portal" tint>
          <p>Envía esta dirección al administrador del cliente. Allí pide un enlace de un solo uso, que le llega a su email.</p>
          <p className="mt-2"><Code>{`${origin}/login?cliente=${tenant.idp_tenant_id}`}</Code></p>
        </Card>
      )}
      <Table
        caption="Usuarios del cliente"
        rows={await listUsers(tenant.idp_tenant_id)}
        rowKey={(u) => u.id}
        empty="Este cliente aún no tiene usuarios."
        columns={[
          { head: 'Email', cell: (u) => maskEmail(session.role, u.email) },
          { head: 'Rol', cell: () => 'Administrador del cliente' },
          { head: 'Acceso', cell: (u) => <Pill tone={u.disabled ? 'neutral' : 'success'}>{u.disabled ? 'Desactivado' : 'Activo'}</Pill> },
          { head: 'Último acceso', cell: (u) => fmtDateTime(u.lastSignIn && new Date(u.lastSignIn).toISOString()) },
        ]}
      />
    </div>
  );
}
