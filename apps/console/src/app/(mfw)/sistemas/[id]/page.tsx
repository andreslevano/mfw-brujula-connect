import { CATALOG } from '@brujula/shared/catalog';
import { isSource } from '@brujula/config';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Card, Code, Facts, Field, inputClass, PageHead } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { SystemPill } from '@/components/ui/status';
import { issueWebhookSecretAction, setCredentialAction, testSystemAction } from '@/lib/actions';
import { configHistory, getSystem } from '@/lib/data';
import { ConfigHistory } from '@/components/config-history';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { can } from '@/lib/permissions';
import { requireCustomer } from '@/lib/session';
import { SYSTEM_FORMS } from '@/lib/system-forms';

export const metadata: Metadata = { title: 'Sistema' };

/**
 * Un sistema del cliente (plan, PR 10): sus datos, la credencial y la prueba de conexión. La credencial solo se
 * escribe: aquí se ve si existe y cuándo caduca, nunca su valor. Otro cliente recibe un 404.
 */
export default async function Sistema({ params }: { params: { id: string } }) {
  const session = await requireCustomer();
  const sys = await getSystem(session.customerId, params.id);
  if (!sys) notFound();
  const manage = can(session.role, 'sistemas.gestionar');
  const changes = await configHistory(session.customerId, { objectPrefix: sys.id });
  const spec = SYSTEM_FORMS[sys.type];
  const entry = CATALOG.find((e) => e.type === sys.type);
  const config = (spec?.config ?? []).map((f) => [f.label, <Code key={f.name}>{String(sys.config[f.name] ?? '')}</Code>] as [string, JSX.Element]);

  return (
    <>
      <PageHead title={sys.name} intro={entry?.name}>
        <SystemPill system={sys} />
      </PageHead>
      <p className="mb-4"><Link className="text-link underline" href="/sistemas">Volver a sistemas</Link></p>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Conexión">
          <Facts items={[
            ...config,
            ['Credencial', sys.auth.secret_ref ? `Guardada · caduca el ${fmtDate(sys.auth.expires_at)}` : 'Sin guardar'],
            ['Última prueba', sys.last_test ? `${sys.last_test.ok ? 'Correcta' : 'Con error'} · ${fmtDateTime(sys.last_test.at)}` : 'Nunca'],
            ...(sys.last_test?.error ? [['Error', sys.last_test.error] as [string, string]] : []),
          ]} />
          {manage && sys.auth.secret_ref && (
            <div className="mt-4"><ActionForm action={testSystemAction} label="Probar la conexión" hidden={{ system: sys.id }} /></div>
          )}
        </Card>
        {manage && spec && (
          <Card title={sys.auth.secret_ref ? 'Cambiar la credencial' : 'Guardar la credencial'}>
            <p className="mb-4 text-secondary text-text-muted">{spec.howTo} Se guarda cifrada y no se vuelve a mostrar; caduca a los 90 días. Al guardarla se prueba la conexión.</p>
            <ActionForm action={setCredentialAction} label="Guardar y probar" variant="primary" hidden={{ system: sys.id, type: sys.type }}>
              {spec.credential.map((f) => (
                <Field key={f.name} id={`cred-${f.name}`} label={f.label} hint={f.hint}>
                  <input id={`cred-${f.name}`} name={f.name} type={f.type ?? 'text'} required autoComplete="off" spellCheck={false} className={inputClass} />
                </Field>
              ))}
            </ActionForm>
          </Card>
        )}
        {isSource(sys.type) && (
          <Card title="Avisos de cambios (webhook)">
            {sys.owner.tenant_id ? (
              <>
                <p className="mb-4 text-secondary text-text-muted">
                  Tu Odoo avisa a Brújula cada vez que cambia un dato, firmando el aviso con esta clave. Se enseña una sola vez:
                  cópiala en el módulo Brújula Connector. Al generar otra, la anterior sigue valiendo 24 horas.
                </p>
                <Facts items={[
                  ['Firma', sys.webhook ? `Generada el ${fmtDateTime(sys.webhook.rotated_at)}` : 'Sin generar'],
                  ...(sys.webhook?.previous_until ? [['Firma anterior', `Válida hasta el ${fmtDateTime(sys.webhook.previous_until)}`] as [string, string]] : []),
                ]} />
                {manage && (
                  <div className="mt-4">
                    <ActionForm
                      action={issueWebhookSecretAction}
                      label={sys.webhook ? 'Generar otra firma' : 'Generar la firma'}
                      hidden={{ system: sys.id }}
                      {...(sys.webhook ? { confirm: { title: 'Generar otra firma', body: 'La firma actual seguirá valiendo 24 horas. Después, solo valdrá la nueva: cámbiala en tu Odoo antes.' } } : {})}
                    />
                  </div>
                )}
              </>
            ) : (
              <p className="text-secondary text-text-muted">Solo los sistemas de un cliente final envían avisos de cambios. Para recibirlos, añade el sistema eligiendo su cliente final.</p>
            )}
          </Card>
        )}
      </div>

      <section className="mt-6 grid gap-3">
        <h2 className="text-section-title">Historial de cambios</h2>
        <p className="text-secondary text-text-muted">Altas, cambios, credenciales, pruebas y firmas, con quién los hizo. Nunca el valor de una credencial.</p>
        <ConfigHistory rows={changes} role={session.role} caption="Historial de cambios del sistema" />
      </section>
    </>
  );
}
