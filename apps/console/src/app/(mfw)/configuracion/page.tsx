import { RULES } from '@brujula/canonical-model';
import type { Metadata } from 'next';
import { Card, Facts, PageHead, Section, Table, Tag } from '@/components/ui';
import { PERMISSIONS, ROLE_LABEL, type Permission } from '@/lib/permissions';
import { services } from '@/lib/server';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Configuración' };


const PERMISSION_LABEL: Record<Permission, string> = {
  'consola.ver': 'Ver la consola', 'provision.reintentar': 'Reintentar altas', 'cuarentena.gestionar': 'Corregir y descartar registros',
  'cuarentena.reprocesar_lote': 'Reprocesar por lotes', 'tareas.cerrar': 'Cerrar tareas manuales', 'mappings.decidir': 'Aprobar mappings', 'fallidos.gestionar': 'Reenviar entregas fallidas',
  'erp.probar': 'Probar el ERP y repetir la carga', 'erp.rotar': 'Rotar claves de ERP', 'demo.alta': 'Alta simulada (solo local)',
  'datos.sin_enmascarar': 'Ver datos sin enmascarar', 'portal.gestionar': 'Gestionar su conexión desde el portal',
  'cuentas.gestionar': 'Invitar, cambiar roles y retirar el acceso',
  'plataforma.ver': 'Ver la lista de clientes de la plataforma', 'plataforma.invitar_admin': 'Invitar al primer administrador de un cliente',
  'plataforma.gestionar_clientes': 'Dar de alta, suspender y reactivar clientes',
  'plataforma.gestionar_equipo': 'Añadir y retirar al soporte de la plataforma',
  'sistemas.gestionar': 'Dar de alta y editar sistemas', 'conexiones.editar': 'Editar y validar conexiones',
  'conexiones.publicar': 'Publicar conexiones y volver a una versión anterior', 'conexiones.operar': 'Activar o desactivar destinos',
};

export default async function Configuracion() {
  await requireCustomer();
  const { rt } = services();
  return (
    <>
      <PageHead title="Configuración" intro="Solo lectura: los cambios se hacen en el repositorio y pasan por revisión. Los miembros y las invitaciones están en Usuarios." />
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
