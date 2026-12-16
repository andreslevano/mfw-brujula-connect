import { PRODUCT_LABEL } from '@brujula/shared/domain';
import type { Metadata } from 'next';
import Link from 'next/link';
import { HourlyChart } from '@/components/hourly-chart';
import { RouteMap } from '@/components/route-map';
import { Card, Empty, Kpis, PageHead, Pill, type Tone } from '@/components/ui';
import { counts, getErpConnection, listTenants } from '@/lib/data';
import { daysUntil, fmtMs, fmtNumber, plural, startOfToday } from '@/lib/format';
import { services } from '@/lib/server';
import { requireCustomer } from '@/lib/session';

export const metadata: Metadata = { title: 'Resumen' };

export default async function Resumen() {
  const { customerId } = await requireCustomer();
  const [tenants, n, stats] = await Promise.all([listTenants(customerId), counts(customerId), services().lineage.stats(startOfToday(), customerId)]);
  const erps = await Promise.all(tenants.map(async (t) => ({ t, erp: await getErpConnection(customerId, t.id) })));

  const attention: { href: string; text: string; state: string; tone: Tone }[] = [
    ...tenants.flatMap((t) =>
      t.provisioning
        .filter((p) => ['error', 'reintentando', 'fallido'].includes(p.state))
        .map((p) => ({ href: `/clientes/${t.id}`, text: `${PRODUCT_LABEL[p.product]} no responde en el alta de ${t.name}`, state: p.state === 'fallido' ? 'Fallido' : 'Reintentando', tone: (p.state === 'fallido' ? 'danger' : 'warning') as Tone })),
    ),
    ...erps.flatMap(({ t, erp }) => {
      const href = `/clientes/${t.id}?tab=erp`;
      if (erp?.status === 'error') return [{ href, text: `La conexión con el ERP de ${t.name} falla`, state: 'Error', tone: 'danger' as Tone }];
      if (erp?.status === 'conectado' && daysUntil(erp.key_expires_at) < 10) return [{ href, text: `La clave del ERP de ${t.name} caduca en ${plural(daysUntil(erp.key_expires_at), 'día', 'días')}`, state: 'Caduca pronto', tone: 'warning' as Tone }];
      return [];
    }),
    ...(n.quarantine ? [{ href: '/cuarentena', text: plural(n.quarantine, 'registro en cuarentena', 'registros en cuarentena'), state: 'Revisar', tone: 'danger' as Tone }] : []),
    ...(n.parked ? [{ href: '/cuarentena', text: plural(n.parked, 'documento a la espera de una dependencia', 'documentos a la espera de una dependencia'), state: 'Aparcado', tone: 'warning' as Tone }] : []),
    ...(n.tasks ? [{ href: '/tareas', text: plural(n.tasks, 'tarea manual abierta', 'tareas manuales abiertas'), state: 'Pendiente', tone: 'info' as Tone }] : []),
  ];

  return (
    <>
      <PageHead title="Resumen" intro="Qué está pasando hoy entre los ERPs de los clientes y los productos." />
      <Kpis
        items={[
          { value: fmtNumber(tenants.filter((t) => t.status !== 'baja_completada').length), label: 'Clientes' },
          { value: fmtNumber(stats.deliveries), label: 'Entregas hoy' },
          { value: fmtMs(stats.p95_ms), label: 'Latencia p95' },
          { value: fmtNumber(n.quarantine), label: 'En cuarentena', tone: n.quarantine ? 'danger' : undefined },
          { value: fmtNumber(n.parked), label: 'Aparcados', tone: n.parked ? 'warning' : undefined },
          { value: fmtNumber(n.tasks), label: 'Tareas abiertas' },
        ]}
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Entregas por hora">
          {stats.deliveries ? <HourlyChart byHour={stats.by_hour} /> : <Empty>Hoy aún no hay entregas.</Empty>}
        </Card>
        <Card title="Necesita atención">
          {attention.length ? (
            <ul className="grid">
              {attention.map((a) => (
                <li key={a.text} className="flex items-start justify-between gap-3 border-b border-border py-2.5 last:border-0">
                  <Link href={a.href} className="underline-offset-4 hover:underline">{a.text}</Link>
                  <Pill tone={a.tone}>{a.state}</Pill>
                </li>
              ))}
            </ul>
          ) : <Empty>Todo en orden.</Empty>}
        </Card>
      </div>
      <Card title="Rutas activas" className="mt-5">
        {tenants.length ? <RouteMap tenants={tenants} /> : <Empty>Todavía no hay clientes. Aparecen al marcarlos en el Odoo de MFW.</Empty>}
      </Card>
    </>
  );
}
