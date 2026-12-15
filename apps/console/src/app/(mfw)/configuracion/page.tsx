import { RULES } from '@brujula/canonical-model';
import type { Metadata } from 'next';
import { Card, Facts, PageHead, Section, Table, Tag } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { activateAccount, rejectAccount } from '@/lib/actions';
import { listPendingAccounts } from '@/lib/data';
import { fmtDateTime } from '@/lib/format';
import { can, PERMISSIONS, ROLE_LABEL, type Permission } from '@/lib/permissions';
import { services } from '@/lib/server';
import { requireStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Configuración' };

const PERMISSION_LABEL: Record<Permission, string> = {
  'consola.ver': 'Ver la consola', 'provision.reintentar': 'Reintentar altas', 'cuarentena.gestionar': 'Corregir y descartar registros',
  'cuarentena.reprocesar_lote': 'Reprocesar por lotes', 'tareas.cerrar': 'Cerrar tareas manuales', 'mappings.decidir': 'Aprobar mappings',
  'erp.probar': 'Probar el ERP y repetir la carga', 'erp.rotar': 'Rotar claves de ERP', 'demo.alta': 'Alta simulada (solo local)',
  'datos.sin_enmascarar': 'Ver datos sin enmascarar', 'portal.gestionar': 'Gestionar su conexión desde el portal',
  'cuentas.gestionar': 'Activar o rechazar cuentas creadas desde la web',
  'sistemas.gestionar': 'Dar de alta y editar sistemas', 'conexiones.editar': 'Editar y validar conexiones',
  'conexiones.publicar': 'Publicar conexiones y volver a una versión anterior', 'conexiones.operar': 'Activar o desactivar destinos',
};

export default async function Configuracion() {
  const session = await requireStaff();
  const { rt } = services();
  const manage = can(session.role, 'cuentas.gestionar');
  const pending = manage ? await listPendingAccounts() : [];
  return (
    <>
      <PageHead title="Configuración" intro="Solo lectura, salvo las cuentas pendientes. El resto de cambios se hacen en el repositorio y pasan por revisión." />
      {manage && (
        <Section title="Cuentas pendientes de activación" note="Se crearon desde la web con el código de invitación. Hasta que les das un rol, no ven nada.">
          <Table
            caption="Cuentas pendientes de activación"
            rows={pending}
            rowKey={(a) => a.uid}
            empty="No hay cuentas pendientes."
            columns={[
              { head: 'Email', cell: (a) => <strong className="break-all">{a.email}</strong> },
              { head: 'Creada', cell: (a) => <span className="tabular-nums">{fmtDateTime(new Date(a.created).toISOString())}</span> },
              {
                head: 'Decisión',
                cell: (a) => (
                  <div className="flex flex-wrap gap-2">
                    <ActionForm action={activateAccount} label="Activar como auditor" hidden={{ uid: a.uid, role: 'mfw_viewer' }} />
                    <ActionForm action={activateAccount} label="Activar como operador" hidden={{ uid: a.uid, role: 'mfw_operator' }} confirm={{ title: 'Activar como operador', body: `${a.email} podrá reintentar altas, gestionar la cuarentena y cerrar tareas.` }} />
                    <ActionForm action={rejectAccount} label="Rechazar" variant="danger" hidden={{ uid: a.uid }} confirm={{ title: 'Rechazar la cuenta', body: `Se borra la cuenta de ${a.email}. Podrá volver a pedirla con el código.` }} />
                  </div>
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
