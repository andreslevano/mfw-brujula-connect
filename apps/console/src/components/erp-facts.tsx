import type { ErpConnection } from '@brujula/shared';
import { daysUntil, fmtDate, fmtDateTime } from '@/lib/format';
import { Facts, Pill } from './ui';

const STATUS = { conectado: ['Conectado', 'success'], error: ['Error de conexión', 'danger'], revocado: ['Revocado', 'neutral'] } as const;

export function ErpFacts({ erp }: { erp: ErpConnection }) {
  const days = daysUntil(erp.key_expires_at);
  const [label, tone] = STATUS[erp.status];
  return (
    <Facts
      items={[
        ['Estado', <Pill key="s" tone={tone}>{label}</Pill>],
        ['URL de Odoo', erp.odoo_url],
        ['Usuario de servicio', erp.service_user],
        ['Clave', '•••••••• (en Secret Manager)'],
        ['Clave creada', fmtDate(erp.key_created_at)],
        ['Caduca', <span key="c" className={days < 10 ? 'text-danger-text' : undefined}>{fmtDate(erp.key_expires_at)} ({days} días)</span>],
        ['Última prueba', erp.last_test_error ?? fmtDateTime(erp.last_test_at)],
        ['Último aviso recibido', fmtDateTime(erp.last_event_at)],
      ]}
    />
  );
}
