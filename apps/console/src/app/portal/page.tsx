import { DATA_CONTRACTS, ENTITY_INFO, type Entity } from '@brujula/canonical-model';
import { PRODUCT_LABEL } from '@brujula/shared/domain';
import type { Metadata } from 'next';
import { ErpFacts } from '@/components/erp-facts';
import { Shell } from '@/components/layout/shell';
import { LoadReport } from '@/components/load-report';
import { Card, Empty, Field, inputClass, PageHead, Section, Table, Tag } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import { ProvisionPill } from '@/components/ui/status';
import { portalRegisterErp, portalRevokeErp, portalRotateErp, portalTestErp } from '@/lib/actions';
import { getErpConnection, getTenant, openQuarantine, ruleTitle } from '@/lib/data';
import { services } from '@/lib/server';
import { requireClient } from '@/lib/session';

export const metadata: Metadata = { title: 'Portal' };
export const dynamic = 'force-dynamic';

export default async function Portal() {
  const session = await requireClient();
  const [tenant, erp, quarantine] = await Promise.all([getTenant(session.customerId, session.tenantId), getErpConnection(session.customerId, session.tenantId), openQuarantine(session.customerId, session.tenantId)]);
  if (!tenant) return null;
  const connected = erp && erp.status !== 'revocado';
  const keyInput = (id: string, required: boolean, hint: string) => (
    <Field id={id} label="Clave API" hint={hint}>
      <input id={id} name="api_key" type="password" autoComplete="off" required={required} minLength={required ? 8 : undefined} aria-describedby={`${id}-hint`} className={inputClass} />
    </Field>
  );
  return (
    <Shell session={session} groups={[{ label: 'Tu cuenta', items: [{ href: '/portal', label: 'Conexión y datos' }] }]} local={services().rt.isLocal}>
      <PageHead title={tenant.name} intro="Conecta tu ERP, comprueba la calidad de tus datos y decide cuándo cortar el acceso." />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Conexión con tu Odoo">
          {connected ? (
            <>
              <ErpFacts erp={erp} />
              <div className="mt-5 flex flex-wrap gap-3">
                <ActionForm action={portalTestErp} label="Probar conexión" />
                <ActionForm action={portalRotateErp} label="Rotar clave" confirm={{ title: 'Rotar la clave', body: 'La clave actual deja de usarse en cuanto la nueva funcione.' }}>
                  {keyInput('rotate_key', false, 'Déjalo vacío para que Odoo genere una.')}
                </ActionForm>
                <ActionForm action={portalRevokeErp} label="Revocar acceso" variant="danger" confirm={{ title: 'Revocar el acceso a tu Odoo', body: 'Brújula deja de leer y escribir en tu ERP al momento. Tus soluciones dejarán de recibir cambios hasta que conectes una clave nueva.' }} />
              </div>
            </>
          ) : (
            <ActionForm action={portalRegisterErp} label="Conectar" variant="primary">
              {erp && <p className="text-text-muted">Revocaste el acceso. Para volver a conectar, crea una clave nueva en Odoo.</p>}
              <Field id="odoo_url" label="URL de tu Odoo" hint="La dirección de tu Odoo 19, con https, que sirva una sola base de datos. Por ejemplo, https://erp.tuempresa.com. El módulo de Brújula necesita Odoo.sh o una instalación propia: en Odoo Online no se puede instalar."><input id="odoo_url" name="odoo_url" type="url" required placeholder="https://erp.tuempresa.com" aria-describedby="odoo_url-hint" className={inputClass} /></Field>
              <Field id="service_user" label="Usuario de servicio" hint="El login de un usuario interno solo para Brújula, sin permisos de administrador. Necesita lectura en productos, contactos, listas de materiales y almacenes, y escritura en productos si recibe resultados (Brújula solo escribe campos x_brujula_*).">
                <input id="service_user" name="service_user" required aria-describedby="service_user-hint" className={inputClass} />
              </Field>
              {keyInput('api_key', true, 'Genérala con el usuario de servicio: sus Preferencias → Seguridad de la cuenta → Nueva clave de API. Se guarda cifrada y no se vuelve a mostrar.')}
            </ActionForm>
          )}
        </Card>
        <Card title="Calidad de tus datos" tint>
          {tenant.lastLoad ? <LoadReport load={tenant.lastLoad} /> : <p className="text-text-muted">Verás aquí el resultado cuando conectes tu Odoo.</p>}
        </Card>
      </div>
      <Section title="Registros por corregir en tu Odoo" note="Al corregirlos en Odoo se vuelven a procesar solos.">
        <Table
          caption="Registros por corregir"
          rows={quarantine}
          rowKey={(q) => q.id}
          empty="No hay nada que corregir."
          columns={[
            { head: 'Registro', cell: (q) => <><strong>{q.object_key}</strong> <span className="text-text-muted">{q.object}</span></> },
            { head: 'Problema', cell: (q) => <><Tag>{q.rule_id}</Tag> {ruleTitle(q.rule_id)}<p className="text-secondary text-text-muted">{q.message}</p></> },
            { head: 'Propuesta', cell: (q) => q.ai_suggestion?.text ?? '—' },
          ]}
        />
      </Section>
      <Section title="Qué compartes con cada solución">
        {tenant.provisioning.length ? (
          <div className="grid gap-5 lg:grid-cols-2">
            {tenant.provisioning.map((p) => {
              const contract = Object.entries(p.product in DATA_CONTRACTS ? DATA_CONTRACTS[p.product as keyof typeof DATA_CONTRACTS] : {}) as [Entity, readonly string[]][];
              return (
                <Card key={p.product} title={PRODUCT_LABEL[p.product]} aside={<ProvisionPill state={p.state} />}>
                  {contract.length ? <ul className="grid gap-2">{contract.map(([e, f]) => <li key={e}><strong>{ENTITY_INFO[e].label}:</strong> {f.join(', ')}</li>)}</ul> : <p className="text-text-muted">No recibe datos de tu ERP.</p>}
                </Card>
              );
            })}
          </div>
        ) : <Empty>No tienes soluciones contratadas.</Empty>}
      </Section>
    </Shell>
  );
}
