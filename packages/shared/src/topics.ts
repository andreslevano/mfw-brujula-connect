import type { Envelope } from './envelope.js';

/** Topics del bus (sección 6.2). Cada uno tiene su `-dlq`. `data.pedido` es fase 2 y no se crea. */
export const TOPICS = [
  'control.cliente',
  'data.erp.changed',
  'data.material',
  'data.proveedor',
  'data.bom',
  'data.almacen',
  'data.resultado',
  'data.writeback',
] as const;
export type Topic = (typeof TOPICS)[number];

export const MAX_DELIVERY_ATTEMPTS = 10;

export type ConsumerService = 'orchestrator' | 'pipeline' | 'erp-connector';

/** Consumidor y ruta push de cada topic. Terraform (`modules/pubsub`) usa la misma tabla. */
export const SUBSCRIPTIONS: Record<Topic, { service: ConsumerService; path: string }> = {
  'control.cliente': { service: 'orchestrator', path: '/pubsub/control.cliente' },
  'data.erp.changed': { service: 'erp-connector', path: '/pubsub/data.erp.changed' },
  'data.material': { service: 'pipeline', path: '/pubsub/data.material' },
  'data.proveedor': { service: 'pipeline', path: '/pubsub/data.proveedor' },
  'data.bom': { service: 'pipeline', path: '/pubsub/data.bom' },
  'data.almacen': { service: 'pipeline', path: '/pubsub/data.almacen' },
  'data.resultado': { service: 'pipeline', path: '/pubsub/data.resultado' },
  'data.writeback': { service: 'erp-connector', path: '/pubsub/data.writeback' },
};

export const dlqOf = (topic: Topic): string => `${topic}-dlq`;

export function orderingKeyOf(topic: Topic, e: Pick<Envelope, 'tenant_id' | 'object' | 'object_key'>): string {
  switch (topic) {
    case 'control.cliente':
      return e.tenant_id;
    case 'data.erp.changed':
    case 'data.resultado':
      return `${e.tenant_id}:${e.object}:${e.object_key}`;
    default:
      return `${e.tenant_id}:${e.object_key}`;
  }
}
