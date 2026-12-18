import { RULES } from '@brujula/canonical-model';
import type { Metadata } from 'next';
import { Card, Facts, Field, inputClass, PageHead, Pill, Section, Table, Tag, type Tone } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { listMembers } from '@brujula/shared';
import { changeMemberRole, inviteMember, removeMemberAction, revokeInvitation } from '@/lib/actions';
import { INVITABLE_ROLES, Invitations, type InvitationState } from '@/lib/invitations';
import { fmtDateTime } from '@/lib/format';
import { can, PERMISSIONS, ROLE_LABEL, type Permission } from '@/lib/permissions';
import { services } from '@/lib/server';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Configuración' };

const STATE: Record<InvitationState, [string, Tone]> = {
  pendiente: ['Pendiente', 'info'], aceptada: ['Aceptada', 'success'], revocada: ['Revocada', 'neutral'], caducada: ['Caducada', 'warning'],
};

const PERMISSION_LABEL: Record<Permission, string> = {
  'consola.ver': 'Ver la consola', 'provision.reintentar': 'Reintentar altas', 'cuarentena.gestionar': 'Corregir y descartar registros',
  'cuarentena.reprocesar_lote': 'Reprocesar por lotes', 'tareas.cerrar': 'Cerrar tareas manuales', 'mappings.decidir': 'Aprobar mappings', 'fallidos.gestionar': 'Reenviar entregas fallidas',
  'erp.probar': 'Probar el ERP y repetir la carga', 'erp.rotar': 'Rotar claves de ERP', 'demo.alta': 'Alta simulada (solo local)',
  'datos.sin_enmascarar': 'Ver datos sin enmascarar', 'portal.gestionar': 'Gestionar su conexión desde el portal',
  'cuentas.gestionar': 'Invitar, cambiar roles y retirar el acceso',
  'plataforma.ver': 'Ver la lista de clientes de la plataforma', 'plataforma.invitar_admin': 'Invitar al primer administrador de un cliente',
  'plataforma.gestionar_clientes': 'Dar de alta, suspender y reactivar clientes',
  'sistemas.gestionar': 'Dar de alta y editar sistemas', 'conexiones.editar': 'Editar y validar conexiones',
  'conexiones.publicar': 'Publicar conexiones y volver a una versión anterior', 'conexiones.operar': 'Activar o desactivar destinos',
};

export default async function Configuracion() {
  const session = await requireCustomer();
  const { db, rt } = services();
  const manage = can(session.role, 'cuentas.gestionar');
  const [invitations, members] = manage
    ? await Promise.all([new Invitations(db.fs, session.customerId).list(), listMembers(db, session.customerId)])
    : [[], []];
  const active = members.filter((m) => m.status === 'activo');
  return (
    <>
      <PageHead title="Configuración" intro="Solo lectura, salvo los miembros y las invitaciones. El resto de cambios se hacen en el repositorio y pasan por revisión." />
      {manage && (
        <Section title="Miembros" note={`Las personas con acceso a ${session.customerName}. Cambiar el rol o retirar el acceso cierra sus sesiones: surte efecto en su siguiente acción. Nadie puede cambiar su propia cuenta y siempre queda al menos un administrador.`}>
          <Table
            caption="Miembros"
            rows={active}
            rowKey={(m) => m.uid}
            empty="Todavía no hay miembros."
            columns={[
              { head: 'Email', cell: (m) => <strong className="break-all">{m.email}</strong> },
              {
                head: 'Rol',
                cell: (m) => m.uid === session.uid ? <span>{ROLE_LABEL[m.role]} (tú)</span> : (
                  <ActionForm action={changeMemberRole} label="Cambiar" hidden={{ uid: m.uid }}>
                    <Field id={`role-${m.uid}`} label={`Rol de ${m.email}`}>
                      <select id={`role-${m.uid}`} name="role" defaultValue={m.role} className={inputClass}>
                        {INVITABLE_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                      </select>
                    </Field>
                  </ActionForm>
                ),
              },
              { head: 'Desde', cell: (m) => <span className="tabular-nums">{fmtDateTime(m.joined_at)}</span> },
              {
                head: 'Acción',
                cell: (m) => m.uid !== session.uid && (
                  <ActionForm action={removeMemberAction} label="Retirar acceso" variant="danger" hidden={{ uid: m.uid }} confirm={{ title: 'Retirar el acceso', body: `${m.email} dejará de poder entrar y sus sesiones se cerrarán.` }} />
                ),
              },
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
      <Card title="Plataforma" tint>
        <Facts
          items={[
            ['Entorno', rt.isLocal ? 'Local con emuladores' : 'Producción'],
            ['Proyecto', rt.project],
            ['Ventana de firma de webhooks', '5 minutos'],
            ['Reintento de aparcados', 'Cada 5 minutos, hasta 24 horas'],
            ['Vida de las claves de ERP', '90 días'],
            ['Tamaño de lote', 'Hasta 50 registros'],
          ]}
        />
      </Card>
      <Section title="Reglas de calidad">
        <Table caption="Reglas de calidad" rows={Object.entries(RULES).filter(([id]) => id !== 'ENTREGA')} rowKey={([id]) => id} empty="" columns={[{ head: 'Regla', cell: ([id]) => <Tag>{id}</Tag> }, { head: 'Qué comprueba', cell: ([, r]) => r.title }, { head: 'Causa', cell: ([, r]) => r.cause }]} />
      </Section>
      <Section title="Permisos por rol">
        <Table caption="Permisos por rol" rows={Object.keys(PERMISSIONS) as Permission[]} rowKey={(p) => p} empty="" columns={[{ head: 'Permiso', cell: (p) => PERMISSION_LABEL[p] }, { head: 'Roles', cell: (p) => PERMISSIONS[p].map((r) => ROLE_LABEL[r]).join(', ') }]} />
      </Section>
    </>
  );
}
