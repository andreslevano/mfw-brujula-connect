import { listDomains, listMembers, NEW_SLUG_MAX, txtValue, type CustomerDomain } from '@brujula/shared';
import type { Metadata } from 'next';
import { Card, Code, Field, inputClass, PageHead, Pill, Section, Table, Tag, type Tone } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { addDomainAction, createCustomerAction, ensureAccessAction, inviteFirstAdmin, removeDomainAction, setCustomerStatusAction, verifyDomainAction } from '@/lib/actions';
import { fmtDateTime } from '@/lib/format';
import { can } from '@/lib/permissions';
import { recordCustomersView } from '@/lib/platform';
import { services } from '@/lib/server';
import { requirePlatform } from '@/lib/session';

export const metadata: Metadata = { title: 'Clientes de la plataforma' };

/**
 * Lo que la plataforma ve de cada cliente: nombre, estado, si su acceso está configurado y cuántas personas tiene.
 * Nada de sus datos (C20). El propietario da de alta clientes, configura su acceso, los suspende o reactiva e invita a
 * su primer administrador (plan, PR 3). Cada acción queda en el registro.
 */
export default async function Plataforma() {
  const session = await requirePlatform();
  const { db } = services();
  const customers = await Promise.all(
    (await db.customers.limit(200).get()).docs.map(async (d) => {
      const c = d.data();
      const [all, domains] = await Promise.all([listMembers(db, d.id), listDomains(db, d.id)]);
      const members = all.filter((m) => m.status === 'activo');
      return { id: d.id, ...c, domains, members: members.length, admins: members.filter((m) => m.role === 'customer_admin').length };
    }),
  );
  customers.sort((a, b) => a.name.localeCompare(b.name));
  await recordCustomersView(customers.length);
  const invite = can(session.role, 'plataforma.invitar_admin');
  const manage = can(session.role, 'plataforma.gestionar_clientes');
  const pending = customers.filter((c) => c.idp_tenant_id && c.status === 'activo' && c.admins === 0);
  const status = (c: (typeof customers)[number]): [string, Tone] =>
    c.status === 'suspendido' ? ['Suspendido', 'danger'] : !c.idp_tenant_id ? ['Sin acceso configurado', 'warning'] : c.admins === 0 ? ['Sin administrador', 'warning'] : ['Activo', 'success'];
  return (
    <>
      <PageHead title="Clientes" intro="Las empresas que usan Brújula. Aquí se dan de alta y se invita a su primer administrador; después, sus usuarios y sus integraciones los gestiona la propia empresa." />
      <Table
        caption="Clientes"
        rows={customers}
        rowKey={(c) => c.id}
        empty="Todavía no hay clientes."
        columns={[
          { head: 'Cliente', cell: (c) => <span className="grid"><strong>{c.name}</strong><Tag>{c.id}</Tag></span> },
          { head: 'Estado', cell: (c) => <Pill tone={status(c)[1]}>{status(c)[0]}</Pill> },
          { head: 'Personas', cell: (c) => <span className="tabular-nums">{c.members}</span> },
          { head: 'Alta', cell: (c) => <span className="whitespace-nowrap tabular-nums">{fmtDateTime(c.created_at)}</span> },
          ...(manage ? [{ head: 'Acciones', cell: (c: (typeof customers)[number]) => <CustomerActions customer={c} /> }] : []),
        ]}
      />
      {manage && (
        <Section title="Nuevo cliente" note="Se crea con su propio acceso, aislado del resto. Después, invita a su primer administrador.">
          <Card>
            <ActionForm action={createCustomerAction} label="Crear cliente" variant="primary">
              <div className="grid items-start gap-4 sm:grid-cols-[2fr_1fr]">
                <Field id="new-name" label="Nombre de la empresa">
                  <input id="new-name" name="name" required maxLength={200} autoComplete="off" className={inputClass} />
                </Field>
                <Field id="new-slug" label="Identificador (opcional)" hint={`Si lo dejas vacío, sale del nombre. Hasta ${NEW_SLUG_MAX} letras minúsculas, números o guiones; no se puede cambiar.`}>
                  <input id="new-slug" name="slug" maxLength={NEW_SLUG_MAX} pattern="[a-z][a-z0-9\-]*" autoComplete="off" className={inputClass} />
                </Field>
              </div>
            </ActionForm>
          </Card>
        </Section>
      )}
      {manage && (
        <Section title="Dominios" note="Con un dominio verificado, el administrador del cliente puede activar la entrada automática: quien tenga email de ese dominio pide acceso y entra como Auditor. El cliente demuestra el dominio con un registro TXT; se vuelve a comprobar cada día y, si desaparece, la entrada por ese dominio se suspende. Retirarlo corta el acceso de quienes entraron por él.">
          <Table
            caption="Dominios de los clientes"
            rows={customers.flatMap((c) => c.domains.map((d) => ({ ...d, customerName: c.name })))}
            rowKey={(d) => d.domain}
            empty="Ningún cliente tiene dominios todavía."
            columns={[
              { head: 'Dominio', cell: (d) => <strong className="break-words">{d.domain}</strong> },
              { head: 'Cliente', cell: (d) => d.customerName },
              { head: 'Estado', cell: (d) => <DomainPill domain={d} /> },
              { head: 'Registro TXT', cell: (d) => <span className="grid gap-1"><Code>{txtValue(d.token)}</Code><span className="text-secondary text-text-muted">Comprobado: {fmtDateTime(d.checked_at)}</span></span> },
              {
                head: 'Acciones',
                cell: (d) => (
                  <div className="flex flex-wrap gap-2">
                    <ActionForm action={verifyDomainAction} label="Verificar" hidden={{ customer: d.customer_id, domain: d.domain }} />
                    <ActionForm
                      action={removeDomainAction}
                      label="Retirar"
                      variant="danger"
                      hidden={{ customer: d.customer_id, domain: d.domain }}
                      confirm={{ title: `Retirar ${d.domain}`, body: `Quienes entraron por este dominio en ${d.customerName} pierden el acceso al momento, hasta que un administrador del cliente decida.` }}
                    />
                  </div>
                ),
              },
            ]}
          />
          <Card title="Añadir un dominio">
            <ActionForm action={addDomainAction} label="Añadir dominio" variant="primary">
              <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
                <Field id="domain-customer" label="Cliente">
                  <select id="domain-customer" name="customer" className={inputClass}>
                    {customers.filter((c) => c.idp_tenant_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </Field>
                <Field id="domain-name" label="Dominio" hint="Solo el dominio, como empresa.com. Un dominio solo puede ser de un cliente, y nunca uno de correo gratuito.">
                  <input id="domain-name" name="domain" required maxLength={253} autoComplete="off" aria-describedby="domain-name-hint" className={inputClass} />
                </Field>
              </div>
            </ActionForm>
          </Card>
        </Section>
      )}
      {invite && pending.length > 0 && (
        <Section title="Primer administrador" note="La invitación sirve una vez y durante 72 horas. Quien la acepte entra en el cliente como administrador y desde ahí invita al resto.">
          <Card title="Invitar al primer administrador">
            <ActionForm action={inviteFirstAdmin} label="Crear invitación" variant="primary">
              <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
                <Field id="first-customer" label="Cliente">
                  <select id="first-customer" name="customer" className={inputClass}>
                    {pending.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </Field>
                <Field id="first-email" label="Email">
                  <input id="first-email" name="email" type="email" autoComplete="off" required className={inputClass} />
                </Field>
              </div>
            </ActionForm>
          </Card>
        </Section>
      )}
    </>
  );
}

function CustomerActions({ customer }: { customer: { id: string; name: string; status: string; idp_tenant_id: string | null } }) {
  const hidden = { customer: customer.id };
  return (
    <div className="flex flex-wrap gap-2">
      {!customer.idp_tenant_id && <ActionForm action={ensureAccessAction} label="Configurar acceso" hidden={hidden} />}
      {customer.status === 'activo' ? (
        <ActionForm
          action={setCustomerStatusAction}
          label="Suspender"
          hidden={{ ...hidden, status: 'suspendido' }}
          confirm={{ title: `Suspender ${customer.name}`, body: 'Nadie de esta empresa podrá entrar en la consola ni en su portal hasta que la reactives. No se borra nada.' }}
        />
      ) : (
        <ActionForm action={setCustomerStatusAction} label="Reactivar" hidden={{ ...hidden, status: 'activo' }} />
      )}
    </div>
  );
}

const DOMAIN_STATE: Record<CustomerDomain['status'], [string, Tone]> = {
  pendiente: ['Sin verificar', 'warning'], verificado: ['Verificado', 'success'], suspendido: ['Suspendido: falta el TXT', 'danger'],
};

function DomainPill({ domain }: { domain: CustomerDomain }) {
  const [label, tone] = DOMAIN_STATE[domain.status];
  return <Pill tone={tone}>{label}</Pill>;
}
