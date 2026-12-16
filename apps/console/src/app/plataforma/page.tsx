import { listMembers } from '@brujula/shared';
import type { Metadata } from 'next';
import { Card, Field, inputClass, PageHead, Pill, Section, Table, Tag, type Tone } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { inviteFirstAdmin } from '@/lib/actions';
import { fmtDateTime } from '@/lib/format';
import { can } from '@/lib/permissions';
import { services } from '@/lib/server';
import { requirePlatform } from '@/lib/session';

export const metadata: Metadata = { title: 'Clientes de la plataforma' };

/**
 * Lo que la plataforma ve de cada cliente en esta fase: nombre, estado, si su acceso está configurado y cuántas
 * personas tiene. Nada de sus datos (C20). El alta y la suspensión de clientes llegan en el PR 3.
 */
export default async function Plataforma() {
  const session = await requirePlatform();
  const { db } = services();
  const customers = await Promise.all(
    (await db.customers.limit(200).get()).docs.map(async (d) => {
      const c = d.data();
      const members = (await listMembers(db, d.id)).filter((m) => m.status === 'activo');
      return { id: d.id, ...c, members: members.length, admins: members.filter((m) => m.role === 'customer_admin').length };
    }),
  );
  customers.sort((a, b) => a.name.localeCompare(b.name));
  const invite = can(session.role, 'plataforma.invitar_admin');
  const pending = customers.filter((c) => c.idp_tenant_id && c.status === 'activo' && c.admins === 0);
  const status = (c: (typeof customers)[number]): [string, Tone] =>
    c.status === 'suspendido' ? ['Suspendido', 'danger'] : !c.idp_tenant_id ? ['Sin acceso configurado', 'warning'] : c.admins === 0 ? ['Sin administrador', 'warning'] : ['Activo', 'success'];
  return (
    <>
      <PageHead title="Clientes" intro="Los clientes de la plataforma. Desde aquí solo se invita al primer administrador de cada uno; después, sus usuarios los gestiona el propio cliente." />
      <Table
        caption="Clientes"
        rows={customers}
        rowKey={(c) => c.id}
        empty="Todavía no hay clientes."
        columns={[
          { head: 'Cliente', cell: (c) => <span className="grid"><strong>{c.name}</strong><Tag>{c.id}</Tag></span> },
          { head: 'Estado', cell: (c) => <Pill tone={status(c)[1]}>{status(c)[0]}</Pill> },
          { head: 'Personas', cell: (c) => <span className="tabular-nums">{c.members}</span> },
          { head: 'Alta', cell: (c) => <span className="tabular-nums">{fmtDateTime(c.created_at)}</span> },
        ]}
      />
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
