import type { Metadata } from 'next';
import { listDomains, listMembers } from '@brujula/shared';
import { Card, Facts, Field, inputClass, PageHead, Pill, Section, Table, type Tone } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { changeMemberRole, inviteMember, removeMemberAction, restoreMemberAction, revokeInvitation, setAutoJoinAction } from '@/lib/actions';
import { INVITABLE_ROLES, Invitations, type InvitationState } from '@/lib/invitations';
import { fmtDateTime, maskEmail } from '@/lib/format';
import { can, ROLE_LABEL } from '@/lib/permissions';
import { services } from '@/lib/server';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Usuarios' };

const STATE: Record<InvitationState, [string, Tone]> = {
  pendiente: ['Pendiente', 'info'], aceptada: ['Aceptada', 'success'], revocada: ['Revocada', 'neutral'], caducada: ['Caducada', 'warning'],
};

/**
 * Usuarios del cliente de la sesión (plan, PR 9; §7): quién tiene acceso y con qué rol. Lo ven todos los roles; solo
 * el administrador invita, cambia roles y retira el acceso, y solo él ve las invitaciones. La entrada por dominio
 * llega con el PR 4.
 */
export default async function Usuarios() {
  const session = await requireCustomer();
  const { db } = services();
  const manage = can(session.role, 'cuentas.gestionar');
  const [invitations, members, domains, customer] = await Promise.all([
    manage ? new Invitations(db.fs, session.customerId).list() : Promise.resolve([]),
    listMembers(db, session.customerId),
    listDomains(db, session.customerId),
    db.customer(session.customerId).get().then((d) => d.data()),
  ]);
  const active = members.filter((m) => m.status === 'activo');
  const withoutAccess = members.filter((m) => m.status === 'sin_acceso');
  const verified = domains.filter((d) => d.status === 'verificado').map((d) => d.domain);
  const autoJoin = customer?.auto_join === true;
  return (
    <>
      <PageHead title="Usuarios" intro={manage ? 'Quién entra en la consola y con qué rol. Lo que puede hacer cada rol está en Configuración.' : 'Quién entra en la consola y con qué rol. Los cambios los hace un administrador.'} />
      {(
        <Section title="Miembros" note={manage ? `Las personas con acceso a ${session.customerName}. Cambiar el rol o retirar el acceso cierra sus sesiones: surte efecto en su siguiente acción. Nadie puede cambiar su propia cuenta y siempre queda al menos un administrador.` : `Las personas con acceso a ${session.customerName}.`}>
          <Table
            caption="Miembros"
            rows={active}
            rowKey={(m) => m.uid}
            empty="Todavía no hay miembros."
            columns={[
              {
                head: 'Persona',
                cell: (m) => (
                  <span className="grid gap-0.5">
                    <strong className="break-words">{manage ? m.email : maskEmail(session.role, m.email)}</strong>
                    <span className="text-secondary text-text-muted">
                      Desde <span className="tabular-nums">{fmtDateTime(m.joined_at)}</span> · {m.via === 'invitacion' ? 'por invitación' : m.via === 'dominio' ? `por su dominio${m.domain ? ` (${m.domain})` : ''}` : 'alta de la plataforma'}
                    </span>
                  </span>
                ),
              },
              {
                head: 'Rol',
                cell: (m) => m.uid === session.uid ? <span>{ROLE_LABEL[m.role]} (tú)</span> : !manage ? ROLE_LABEL[m.role] : (
                  <ActionForm action={changeMemberRole} label="Cambiar" hidden={{ uid: m.uid }}>
                    <Field id={`role-${m.uid}`} label={`Rol de ${m.email}`}>
                      <select id={`role-${m.uid}`} name="role" defaultValue={m.role} className={inputClass}>
                        {INVITABLE_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                      </select>
                    </Field>
                  </ActionForm>
                ),
              },
              ...(!manage ? [] : [{
                head: 'Acción',
                cell: (m: (typeof active)[number]) => m.uid !== session.uid && (
                  <ActionForm action={removeMemberAction} label="Retirar acceso" variant="danger" hidden={{ uid: m.uid }} confirm={{ title: 'Retirar el acceso', body: `${m.email} dejará de poder entrar y sus sesiones se cerrarán.` }} />
                ),
              }]),
            ]}
          />
        </Section>
      )}
      <Section title="Entrada por dominio" note="Con la entrada automática activada, quien tenga email de un dominio verificado de tu empresa puede pedir acceso desde la página de acceso y entra como Auditor. Después puedes cambiar su rol o retirarle el acceso como a cualquiera. Los dominios los añade y verifica la plataforma.">
        <Card>
          <Facts items={[
            ['Dominios verificados', verified.length ? verified.join(', ') : 'Ninguno'],
            ['Entrada automática', autoJoin ? <Pill tone="success">Activada</Pill> : <Pill tone="neutral">Desactivada</Pill>],
          ]} />
          {manage && (
            <div className="mt-4">
              <ActionForm
                action={setAutoJoinAction}
                label={autoJoin ? 'Desactivar la entrada automática' : 'Activar la entrada automática'}
                hidden={{ enabled: String(!autoJoin) }}
                disabled={!autoJoin && verified.length === 0}
                confirm={autoJoin
                  ? { title: 'Desactivar la entrada automática', body: 'Nadie más podrá entrar por su dominio. Quien ya entró conserva su acceso.' }
                  : { title: 'Activar la entrada automática', body: `Cualquiera con email de ${verified.join(', ')} podrá pedir acceso y entrar como Auditor: verá la consola, sin poder cambiar nada.` }}
              />
            </div>
          )}
        </Card>
      </Section>
      {manage && withoutAccess.length > 0 && (
        <Section title="Sin acceso" note="Entraron por un dominio que se ha retirado y perdieron el acceso al momento. Decide si lo recuperan, con qué rol, o retíraselo del todo.">
          <Table
            caption="Personas sin acceso"
            rows={withoutAccess}
            rowKey={(m) => m.uid}
            empty=""
            columns={[
              { head: 'Persona', cell: (m) => <span className="grid gap-0.5"><strong className="break-words">{m.email}</strong><span className="text-secondary text-text-muted">Sin acceso desde <span className="tabular-nums">{fmtDateTime(m.updated_at)}</span></span></span> },
              {
                head: 'Devolver el acceso',
                cell: (m) => (
                  <ActionForm action={restoreMemberAction} label="Devolver" hidden={{ uid: m.uid }}>
                    <Field id={`restore-${m.uid}`} label={`Rol de ${m.email}`}>
                      <select id={`restore-${m.uid}`} name="role" defaultValue={m.role} className={inputClass}>
                        {INVITABLE_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                      </select>
                    </Field>
                  </ActionForm>
                ),
              },
              {
                head: 'Acción',
                cell: (m) => <ActionForm action={removeMemberAction} label="Retirar del todo" variant="danger" hidden={{ uid: m.uid }} confirm={{ title: 'Retirar el acceso', body: `${m.email} no podrá volver a entrar salvo con una invitación nueva.` }} />,
              },
            ]}
          />
        </Section>
      )}
      {manage && (
        <Section title="Invitaciones" note="Fuera de la entrada por dominio, se entra por invitación: un enlace para un email y un rol, de un solo uso y durante 72 horas. Para entrar hace falta además el enlace que llega a ese email. No se puede invitar a quien ya tiene cuenta en otro sitio.">
          <Card title="Invitar a alguien">
            <ActionForm action={inviteMember} label="Crear invitación" variant="primary">
              <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
                <Field id="invite-email" label="Email">
                  <input id="invite-email" name="email" type="email" autoComplete="off" required className={inputClass} />
                </Field>
                <Field id="invite-role" label="Rol">
                  <select id="invite-role" name="role" defaultValue="customer_viewer" className={inputClass}>
                    {INVITABLE_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                  </select>
                </Field>
              </div>
            </ActionForm>
          </Card>
          <Table
            caption="Invitaciones recientes"
            rows={invitations}
            rowKey={(i) => i.id}
            empty="No hay invitaciones."
            columns={[
              { head: 'Email', cell: (i) => <strong className="break-all">{i.email}</strong> },
              { head: 'Rol', cell: (i) => ROLE_LABEL[i.role] },
              { head: 'Estado', cell: (i) => <Pill tone={STATE[i.state][1]}>{STATE[i.state][0]}</Pill> },
              { head: 'Caduca', cell: (i) => <span className="tabular-nums">{fmtDateTime(i.expires_at)}</span> },
              { head: 'Invitó', cell: (i) => <span className="break-all">{i.created_by}</span> },
              {
                head: 'Acción',
                cell: (i) => i.state === 'pendiente' && (
                  <ActionForm action={revokeInvitation} label="Revocar" variant="danger" hidden={{ id: i.id }} confirm={{ title: 'Revocar la invitación', body: `El enlace enviado a ${i.email} dejará de servir.` }} />
                ),
              },
            ]}
          />
        </Section>
      )}
    </>
  );
}
