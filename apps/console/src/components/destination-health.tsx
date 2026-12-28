import type { DestinationStats } from '@brujula/shared';
import Link from 'next/link';
import { Pill, type Tone } from '@/components/ui';
import { fmtDateTime, plural } from '@/lib/format';

export interface DestinationHealthInput {
  stats: DestinationStats | undefined;
  /** Fin de la espera del disyuntor, si está abierto. */
  waitingUntil: string | null;
  /** Entregas fallidas pendientes de este destino y cliente final. */
  failed: number;
  enabled: boolean;
  /** Añade «en 24 h» cuando no hay una cabecera que ya lo diga. */
  window?: boolean;
}

/**
 * Estado de un destino en las últimas 24 horas (plan, PR 9). Va de lo más grave a lo más leve: con el destino en
 * pausa o en espera no hay más que decir; un error posterior a la última entrega pesa más que los fallidos.
 */
export function destinationState(d: DestinationHealthInput): [string, Tone] {
  const s = d.stats;
  if (!d.enabled) return ['En pausa', 'neutral'];
  if (d.waitingUntil) return ['En espera por errores', 'danger'];
  if (s?.last_error && (!s.last_delivered || s.last_error > s.last_delivered)) return ['Con errores', 'danger'];
  if (d.failed > 0) return ['Con entregas fallidas', 'warning'];
  if (s && s.parked > 0) return ['Con aparcados', 'warning'];
  if (s && s.delivered > 0) return ['Entregando', 'success'];
  return ['Sin entregas en 24 h', 'neutral'];
}

export function DestinationPill(d: DestinationHealthInput) {
  const [label, tone] = destinationState(d);
  return <Pill tone={tone}>{label}</Pill>;
}

/** Cifras de las últimas 24 horas y fechas de la última entrega y el último error. Solo lo que no es cero. */
export function DestinationFigures({ stats, failed, waitingUntil, window = false }: DestinationHealthInput) {
  const parts = [
    plural(stats?.delivered ?? 0, 'entregado', 'entregados'),
    ...(stats?.rejected ? [plural(stats.rejected, 'rechazado', 'rechazados')] : []),
    ...(stats?.errors ? [plural(stats.errors, 'error', 'errores')] : []),
    ...(stats?.parked ? [plural(stats.parked, 'aparcado', 'aparcados')] : []),
  ];
  return (
    <div className="grid gap-0.5 text-secondary">
      <span className="tabular-nums">{parts.join(' · ')}{window && <span className="text-text-muted"> en 24 h</span>}</span>
      <span className="text-text-muted tabular-nums">
        Última entrega: {fmtDateTime(stats?.last_delivered ?? null)}
        {stats?.last_error ? ` · último error: ${fmtDateTime(stats.last_error)}` : ''}
      </span>
      {waitingUntil && <span className="text-text-muted">Ha fallado 5 veces seguidas: lo suyo espera en aparcados hasta {fmtDateTime(waitingUntil)}.</span>}
      {failed > 0 && <Link className="text-link underline" href="/entregas-fallidas"><span className="tabular-nums">{plural(failed, 'entrega fallida', 'entregas fallidas')}</span> por revisar</Link>}
    </div>
  );
}
