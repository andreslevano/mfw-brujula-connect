import { RULES } from '@brujula/canonical-model';
import type { Metadata } from 'next';
import { Card, Facts, Field, inputClass, PageHead, Pill, Section, Table, Tag, type Tone } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { inviteStaff, revokeInvitation } from '@/lib/actions';
import { INVITABLE_ROLES, Invitations, type InvitationState } from '@/lib/invitations';
import { fmtDateTime } from '@/lib/format';
import { can, PERMISSIONS, ROLE_LABEL, type Permission } from '@/lib/permissions';
import { services } from '@/lib/server';
import { requireStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Configuración' };

const STATE: Record<InvitationState, [string, Tone]> = {
  pendiente: ['Pendiente', 'info'], aceptada: ['Aceptada', 'success'], revocada: ['Revocada', 'neutral'], caducada: ['Caducada', 'warning'],
};

const PERMISSION_LABEL: Record<Permission, string> = {
  'consola.ver': 'Ver la consola', 'provision.reintentar': 'Reintentar altas', 'cuarentena.gestionar': 'Corregir y descartar registros',
  'cuarentena.reprocesar_lote': 'Reprocesar por lotes', 'tareas.cerrar': 'Cerrar tareas manuales', 'mappings.decidir': 'Aprobar mappings',
  'erp.probar': 'Probar el ERP y repetir la carga', 'erp.rotar': 'Rotar claves de ERP', 'demo.alta': 'Alta simulada (solo local)',
  'datos.sin_enmascarar': 'Ver datos sin enmascarar', 'portal.gestionar': 'Gestionar su conexión desde el portal',
  'cuentas.gestionar': 'Invitar al equipo y revocar invitaciones',
};

export default async function Configuracion() {
  const session = await requireStaff();
  const { db, rt } = services();
  const manage = can(session.role, 'cuentas.gestionar');
  const invitations = manage ? await new Invitations(db.fs).list() : [];
  return (
    <>
      <PageHead title="Configuración" intro="Solo lectura, salvo las invitaciones. El resto de cambios se hacen en el repositorio y pasan por revisión." />
      {manage && (
        <Section title="Invitaciones" note="El acceso del equipo es solo por invitación: un enlace para un email y un rol, de un solo uso y durante 72 horas. Para entrar hace falta además el enlace que llega a ese email.">
          <Card title="Invitar a alguien">
            <ActionForm action={inviteStaff} label="Crear invitación" variant="primary">
              <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
                <Field id="invite-email" label="Email">
                  <input id="invite-email" name="email" type="email" autoComplete="off" required className={inputClass} />
                </Field>
                <Field id="invite-role" label="Rol">
                  <select id="invite-role" name="role" defaultValue="mfw_viewer" className={inputClass}>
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
