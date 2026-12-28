import { isApiProduct, tenantIdSchema, PRODUCT_LABEL } from '@brujula/shared/domain';
import { DestinationFigures, DestinationPill, type DestinationHealthInput } from '@/components/destination-health';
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
import { checkParityAction, retryProvision, rotateErp, runInitialLoad, setRoutingAction, testErp, v1TemplateAction } from '@/lib/actions';
import { breakers, destinationKey, destinationStats, getErpConnection, getTenant, listConfiguredConnections, listFailed, listUsers, openQuarantine, type TenantRow } from '@/lib/data';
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

async function Provision({ tenant, session }: { tenant: TenantRow; session: CustomerSession }) {
  const [stats, failed, breakerOf] = await Promise.all([destinationStats(session.customerId), listFailed(session.customerId), breakers(['avocat', 'norte'])]);
  const now = new Date().toISOString();
  const health = (product: string): DestinationHealthInput => ({
    stats: stats.get(destinationKey(tenant.id, product)),
    waitingUntil: (breakerOf[product]?.open_until ?? '') > now ? breakerOf[product]?.open_until ?? null : null,
    failed: failed.filter((f) => f.target_id === product && f.tenant_id === tenant.id).length,
    enabled: true,
  });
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
            {
              head: 'Entregas (24 h)',
              cell: (p) => (isApiProduct(p.product) && p.state === 'activo'
                ? <div className="grid gap-1"><DestinationPill {...health(p.product)} /><DestinationFigures {...health(p.product)} /></div>
                : <span className="text-text-muted">{isApiProduct(p.product) ? '—' : 'Sin datos: tarea manual'}</span>),
            },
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
      {erp.status !== 'revocado' && <Routing tenant={tenant} session={session} />}
    </div>
  );
}

/**
 * Ruta de los datos del cliente final (plan, PR 8): la de la v1, a todo lo contratado con el contrato entero, o una
 * conexión publicada. Para pasar a la conexión hay que comprobar antes que entrega lo mismo que la v1.
 */
async function Routing({ tenant, session }: { tenant: TenantRow; session: CustomerSession }) {
  const connections = (await listConfiguredConnections(session.customerId)).filter((c) => c.tenant_id === tenant.id);
  const using = tenant.routing ? connections.find((c) => c.id === tenant.routing?.connection_id) : undefined;
  const check = tenant.routing_check;
  const edit = can(session.role, 'conexiones.editar');
  const publish = can(session.role, 'conexiones.publicar');
  return (
    <Card title="Ruta de los datos" className="lg:col-span-2">
      <Facts items={[
        ['Ahora', tenant.routing ? <>Por la conexión <Link className="text-link underline" href={`/conexiones/${tenant.routing.connection_id}`}>{using?.name ?? tenant.routing.connection_id}</Link> desde el {fmtDateTime(tenant.routing.since)}</> : 'Ruta de la v1: a todo lo contratado, con el contrato entero'],
        ['Última comprobación', check ? <>{check.ok ? <Pill tone="success">Igual que la v1</Pill> : <Pill tone="danger">Con diferencias</Pill>} <span className="text-secondary text-text-muted">versión {check.version} · <span className="tabular-nums">{fmtNumber(check.records)}</span> registros · {fmtDateTime(check.checked_at)}</span></> : 'Ninguna'],
      ]} />
      <p className="my-3 text-secondary text-text-muted">
        Con una conexión, sus datos maestros y la carga inicial se entregan según ella (destinos, campos, filtros y mapping). Los resultados que vuelven al ERP no cambian. Puedes volver a la v1 en cualquier momento.
      </p>
      {connections.length === 0 ? (
        edit && <ActionForm action={v1TemplateAction} label="Preparar la conexión equivalente" variant="primary" hidden={{ tenant: tenant.id }} />
      ) : (
        <ul className="grid gap-3">
          {connections.map((c) => {
            const ready = c.status === 'publicada' && check?.ok === true && check.connection_id === c.id && check.version === c.published_version;
            const active = tenant.routing?.connection_id === c.id;
            return (
              <li key={c.id} className="grid gap-2 border-t border-border pt-3">
                <span className="flex flex-wrap items-center gap-2">
                  <Link className="font-semibold text-link underline" href={`/conexiones/${c.id}`}>{c.name}</Link>
                  <span className="text-secondary text-text-muted">{c.published_version ? `versión ${c.published_version} publicada` : 'sin publicar'}</span>
                  {active && <Pill tone="success">En uso</Pill>}
                </span>
                <span className="flex flex-wrap items-start gap-3">
                  {edit && <ActionForm action={checkParityAction} label="Comprobar paridad" hidden={{ tenant: tenant.id, connection: c.id }} disabled={!c.published_version} />}
                  {publish && (
                    // Un solo formulario que cambia de sentido: así su mensaje sigue a la vista después de cambiar.
                    <ActionForm
                      action={setRoutingAction}
                      label={active ? 'Volver a la v1' : 'Usar esta conexión'}
                      variant={active ? 'secondary' : 'primary'}
                      hidden={{ tenant: tenant.id, connection: active ? '' : c.id }}
                      disabled={!active && !ready}
                      confirm={active
                        ? { title: 'Volver a la ruta de la v1', body: 'Lo que llegue desde ahora irá a todo lo contratado, con el contrato entero, como antes.' }
                        : { title: `Usar ${c.name}`, body: 'Lo que llegue desde ahora de este cliente final se entregará según la conexión. Puedes volver a la v1 en cualquier momento.' }}
                    />
                  )}
                </span>
              </li>
            );
          })}
          {edit && <li className="border-t border-border pt-3"><ActionForm action={v1TemplateAction} label="Preparar otra conexión equivalente" hidden={{ tenant: tenant.id }} /></li>}
        </ul>
      )}
    </Card>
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
