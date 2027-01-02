import type { Metadata } from 'next';
import { Card, Field, inputClass, PageHead, Pill, Table } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { Icon } from '@/components/ui/icon';
import { addSupportAction, removeSupportAction } from '@/lib/actions';
import { fmtDateTime } from '@/lib/format';
import { can, ROLE_LABEL } from '@/lib/permissions';
import { platformTeam } from '@/lib/platform';

export const metadata: Metadata = { title: 'Equipo de la plataforma' };

/** Equipo de la plataforma (plan, PR 12): el propietario y el soporte, que lo ve todo en solo lectura. */
export default async function PlatformTeam({ searchParams }: { searchParams: { retirado?: string } }) {
  const { session, rows } = await platformTeam();
  const manage = can(session.role, 'plataforma.gestionar_equipo');
  const removed = /^\d{1,16}$/.test(searchParams.retirado ?? '') ? searchParams.retirado : null;
  return (
    <>
      <PageHead title="Equipo" intro="Quién entra en la plataforma. El soporte ve lo mismo que el propietario, en solo lectura: no da de alta ni suspende clientes, no invita administradores y no cambia nada de un cliente." />
      {removed && (
        <p role="status" className="mb-4 flex items-center gap-2 font-semibold text-success-text">
          <Icon name="check" /> Retirado del soporte. Ha perdido el acceso y su cuenta se ha borrado.
        </p>
      )}
      <Table
        caption="Equipo de la plataforma"
        rows={rows}
        rowKey={(m) => m.uid}
        empty="Nadie más en el equipo."
        columns={[
          { head: 'Persona', cell: (m) => <span className="grid"><strong className="break-words">{m.email}</strong><span className="text-secondary text-text-muted">desde el {fmtDateTime(m.createdAt)}</span></span> },
          { head: 'Papel', cell: (m) => <Pill tone={m.role === 'platform_owner' ? 'info' : 'neutral'}>{ROLE_LABEL[m.role]}</Pill> },
          { head: 'Última entrada', cell: (m) => <span className="whitespace-nowrap tabular-nums">{m.lastSignIn ? fmtDateTime(m.lastSignIn) : 'Aún no ha entrado'}</span> },
          ...(manage
            ? [{
                head: 'Acciones',
                cell: (m: (typeof rows)[number]) => (m.role === 'platform_support'
                  ? <ActionForm action={removeSupportAction} label="Retirar" variant="danger" hidden={{ uid: m.uid }} confirm={{ title: 'Retirar del soporte', body: `${m.email} pierde el acceso al momento y su cuenta se borra.` }} />
                  : '—'),
              }]
            : []),
        ]}
      />
      {manage && (
        <Card title="Añadir al soporte" className="mt-6 max-w-xl">
          <p className="mb-4 text-secondary text-text-muted">Entra desde la página de acceso con su email, como tú. Un email que ya entra como cliente o por un portal no puede ser también de soporte.</p>
          {/* Con otra clave tras retirar a alguien, el formulario se monta de nuevo y no arrastra su mensaje anterior. */}
          <ActionForm key={removed ?? 'inicio'} action={addSupportAction} label="Añadir">
            <Field id="support-email" label="Email">
              <input id="support-email" name="email" type="email" required maxLength={254} autoComplete="off" className={inputClass} />
            </Field>
          </ActionForm>
        </Card>
      )}
    </>
  );
}
