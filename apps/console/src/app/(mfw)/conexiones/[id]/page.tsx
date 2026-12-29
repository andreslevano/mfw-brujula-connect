import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Card, Facts, PageHead, Pill, Table } from '@/components/ui';
import { ActionForm } from '@/components/ui/action-form';
import {
  proposeMappingAction, publishConnectionAction, rollbackConnectionAction, saveDraftAction, setConnectionActiveAction, setTargetEnabledAction, validateConnectionAction,
} from '@/lib/actions';
import { destinationOptions, ENTITY_LABEL } from '@/lib/connection-options';
import { MASTER_ENTITIES as ENTITY_ORDER } from '@brujula/canonical-model';
import { breakers, configHistory, destinationKey, destinationStats, getConnection, listFailed, listSystems, listTenants } from '@/lib/data';
import { ConfigHistory } from '@/components/config-history';
import { DestinationFigures, DestinationPill } from '@/components/destination-health';
import { fmtDateTime } from '@/lib/format';
import { can } from '@/lib/permissions';
import { requireCustomer } from '@/lib/session';
import { SimulationPanel } from './simulation';
import { SpecEditor, type SpecDraft } from './spec-editor';

export const metadata: Metadata = { title: 'Conexión' };

const STATUS = {
  borrador: { tone: 'info', label: 'Sin publicar' },
  publicada: { tone: 'success', label: 'Publicada' },
  desactivada: { tone: 'neutral', label: 'Desactivada' },
} as const;
const VERSION = {
  borrador: { tone: 'info', label: 'Borrador' },
  validada: { tone: 'warning', label: 'Validada, sin publicar' },
  publicada: { tone: 'success', label: 'En uso' },
  sustituida: { tone: 'neutral', label: 'Sustituida' },
} as const;

/**
 * Editor de una conexión (plan, PR 10): destinos, objetos, campos y filtros; validar, publicar, versiones y vuelta
 * atrás; pausa por destino. Lo publicado es lo único que corre. Otro cliente recibe un 404.
 */
export default async function Conexion({ params }: { params: { id: string } }) {
  const session = await requireCustomer();
  const detail = await getConnection(session.customerId, params.id);
  if (!detail) notFound();
  const { connection: c, versions, targets } = detail;
  const [systems, tenants, failed] = await Promise.all([listSystems(session.customerId), listTenants(session.customerId), listFailed(session.customerId)]);
  const edit = can(session.role, 'conexiones.editar');
  const publish = can(session.role, 'conexiones.publicar');
  const operate = can(session.role, 'conexiones.operar');

  const draft = versions.find((v) => v.n === c.draft_version) ?? null;
  const published = versions.find((v) => v.n === c.published_version) ?? null;
  const base = draft ?? published;
  const source = systems.find((s) => s.id === c.source_system_id);
  const options = destinationOptions(systems.filter((s) => s.id !== c.source_system_id));
  const findings = draft?.validation?.findings ?? [];
  const hidden = { connection: c.id, rev: String(c.rev) };
  const publishedTargets = published?.spec.targets.map((t) => t.target_id) ?? [];
  const [breakerOf, stats, changes] = await Promise.all([breakers(publishedTargets), destinationStats(session.customerId), configHistory(session.customerId, { objectPrefix: c.id })]);
  const now = new Date().toISOString();
  const simEntities = ENTITY_ORDER.filter((e) => base?.spec.targets.some((t) => t.objects.some((o) => o.entity === e)));

  return (
    <>
      <PageHead title={c.name} intro={`Origen: ${source?.name ?? '—'}${c.tenant_id ? ` · Cliente final: ${tenants.find((t) => t.id === c.tenant_id)?.name ?? c.tenant_id}` : ''}`}>
        <Pill tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Pill>
      </PageHead>
      <p className="mb-4"><Link className="text-link underline" href="/conexiones">Volver a conexiones</Link></p>

      <div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]">
        <Card title={draft ? `Borrador · versión ${draft.n}` : 'Qué envía y a quién'}>
          {draft && (
            <p className="mb-4 flex flex-wrap items-center gap-2">
              <Pill tone={VERSION[draft.state].tone}>{VERSION[draft.state].label}</Pill>
              <span className="text-secondary text-text-muted">Guardado el {fmtDateTime(draft.updated_at)} por {draft.updated_by}</span>
            </p>
          )}
          {findings.length > 0 && (
            <ul className="mb-4 grid gap-1.5" aria-label="Resultado de la validación">
              {findings.map((f, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2">
                  <Pill tone={f.level === 'error' ? 'danger' : 'warning'}>{f.level === 'error' ? 'Error' : 'Aviso'}</Pill>
                  <span>{f.message}</span>
                </li>
              ))}
            </ul>
          )}
          {edit ? (
            <ActionForm action={saveDraftAction} label="Guardar borrador" variant="primary" hidden={hidden}>
              {/* Con otra versión de base (publicar, volver atrás), el editor empieza de nuevo desde ella. */}
              <SpecEditor key={`${base?.n ?? 0}-${base?.spec_sha256 ?? ''}`} initial={(base?.spec ?? { objects: [], trigger: { kind: 'webhook' }, targets: [] }) as SpecDraft} options={options} entityLabels={ENTITY_LABEL} readOnly={false} />
            </ActionForm>
          ) : (
            <SpecEditor initial={(base?.spec ?? { objects: [], trigger: { kind: 'webhook' }, targets: [] }) as SpecDraft} options={options} entityLabels={ENTITY_LABEL} readOnly />
          )}
          {edit && (
            <div className="mt-4 flex flex-wrap items-start gap-3 border-t border-border pt-4">
              <ActionForm action={validateConnectionAction} label="Validar" hidden={hidden} disabled={draft?.state !== 'borrador'} />
              {publish && (
                <ActionForm
                  action={publishConnectionAction}
                  label={draft ? `Publicar la versión ${draft.n}` : 'Publicar'}
                  variant="primary"
                  hidden={hidden}
                  disabled={draft?.state !== 'validada'}
                  confirm={{ title: draft ? `Publicar la versión ${draft.n}` : 'Publicar', body: 'Lo que llegue desde ahora se entregará con esta versión. Lo que ya está en camino termina con la anterior.' }}
                />
              )}
            </div>
          )}
        </Card>

        {edit && base && simEntities.length > 0 && (
          <Card title="Campos propios y simulación" className="lg:col-start-1">
            <p className="mb-3 text-secondary text-text-muted">
              La IA mira los campos propios del origen (los <span className="font-mono">x_</span>) con ejemplos enmascarados y propone a qué campo
              corresponden. Guarda antes los cambios del editor: la propuesta se añade al borrador.
            </p>
            <div className="mb-5 flex flex-wrap items-start gap-3">
              {simEntities.map((e) => (
                <ActionForm key={e} action={proposeMappingAction} label={`Proponer con IA · ${ENTITY_LABEL[e]}`} hidden={{ ...hidden, entity: e }} />
              ))}
            </div>
            <h3 className="mb-2 font-heading text-subsection">Simular</h3>
            <p className="mb-3 text-secondary text-text-muted">Pasa unos registros del origen por esta versión, sin enviar ni guardar nada.</p>
            <SimulationPanel
              connection={c.id}
              entities={simEntities}
              labels={ENTITY_LABEL}
              targets={Object.fromEntries(base.spec.targets.map((t) => [t.target_id, options.find((o) => o.system_id === t.system_id)?.name ?? t.target_id]))}
            />
          </Card>
        )}

        <div className="grid gap-4 lg:col-start-2 lg:row-start-1">
          <Card title="En uso">
            <Facts items={[
              ['Versión publicada', published ? `${published.n} · ${fmtDateTime(published.published?.at ?? null)}` : 'Ninguna'],
              ['Estado', STATUS[c.status].label],
            ]} />
            {publish && c.published_version && (
              <div className="mt-4">
                <ActionForm
                  action={setConnectionActiveAction}
                  label={c.status === 'desactivada' ? 'Activar la conexión' : 'Desactivar la conexión'}
                  variant={c.status === 'desactivada' ? 'secondary' : 'danger'}
                  hidden={{ ...hidden, active: String(c.status === 'desactivada') }}
                  {...(c.status !== 'desactivada' ? { confirm: { title: 'Desactivar la conexión', body: 'No se entregará nada de esta conexión hasta que la vuelvas a activar.' } } : {})}
                />
              </div>
            )}
          </Card>

          {published && (
            <Card title="Destinos">
              <ul className="grid gap-3">
                {published.spec.targets.map((t) => {
                  const enabled = targets[t.target_id]?.enabled ?? true;
                  const name = systems.find((s) => s.id === t.system_id)?.name ?? t.target_id;
                  const health = {
                    stats: stats.get(destinationKey(c.tenant_id, t.target_id)),
                    waitingUntil: (breakerOf[t.target_id]?.open_until ?? '') > now ? breakerOf[t.target_id]?.open_until ?? null : null,
                    failed: failed.filter((f) => f.target_id === t.target_id && f.tenant_id === c.tenant_id).length,
                    enabled,
                  };
                  return (
                    <li key={t.target_id} className="grid gap-2">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{name}</span>
                        <DestinationPill {...health} />
                      </span>
                      <DestinationFigures {...health} window />
                      {operate && (
                        <ActionForm
                          action={setTargetEnabledAction}
                          label={enabled ? 'Pausar' : 'Reanudar'}
                          hidden={{ connection: c.id, target: t.target_id, enabled: String(!enabled) }}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <section className="mt-6 grid gap-3">
        <h2 className="text-section-title">Versiones</h2>
        <Table
          caption="Versiones de la conexión"
          rows={versions}
          rowKey={(v) => String(v.n)}
          empty="Sin versiones."
          columns={[
            { head: 'Versión', cell: (v) => <span className="tabular-nums">{v.n}</span> },
            { head: 'Estado', cell: (v) => <Pill tone={VERSION[v.state].tone}>{VERSION[v.state].label}</Pill> },
            { head: 'Publicada', cell: (v) => (v.published ? `${fmtDateTime(v.published.at)} · ${v.published.by}` : '—') },
            { head: 'Destinos', cell: (v) => v.spec.targets.map((t) => systems.find((s) => s.id === t.system_id)?.name ?? t.target_id).join(', ') || '—' },
          ]}
        />
        {publish && c.publish_history.length > 0 && (
          <ActionForm
            action={rollbackConnectionAction}
            label="Volver a la versión anterior"
            hidden={hidden}
            disabled={c.publish_history.length < 2}
            confirm={{ title: 'Volver a la versión anterior', body: 'La versión publicada pasa a ser la anterior. Lo que ya está en camino termina con la versión con la que salió.' }}
          />
        )}
      </section>

      <section className="mt-6 grid gap-3">
        <h2 className="text-section-title">Historial de cambios</h2>
        <p className="text-secondary text-text-muted">Cada cambio de la conexión y de sus destinos, con quién lo hizo. Se guarda cinco años y no se puede modificar.</p>
        <ConfigHistory rows={changes} role={session.role} caption="Historial de cambios de la conexión" />
      </section>
    </>
  );
}
