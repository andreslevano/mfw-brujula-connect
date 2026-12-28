import type { Metadata } from 'next';
import { listMembers } from '@brujula/shared';
import { Card, Field, inputClass, PageHead, Pill, Section, Table, type Tone } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { changeMemberRole, inviteMember, removeMemberAction, revokeInvitation } from '@/lib/actions';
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
  const [invitations, members] = await Promise.all([
    manage ? new Invitations(db.fs, session.customerId).list() : Promise.resolve([]),
    listMembers(db, session.customerId),
  ]);
  const active = members.filter((m) => m.status === 'activo');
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
                      Desde <span className="tabular-nums">{fmtDateTime(m.joined_at)}</span> · {m.via === 'invitacion' ? 'por invitación' : 'alta de la plataforma'}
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
      {manage && (
        <Section title="Invitaciones" note="El acceso es solo por invitación: un enlace para un email y un rol, de un solo uso y durante 72 horas. Para entrar hace falta además el enlace que llega a ese email. No se puede invitar a quien ya tiene cuenta en otro sitio.">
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
