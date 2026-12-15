# ADR 0003: Avocat y Norte se integran por el contrato 7.2

- **Estado:** Supuesto: pendiente de confirmar
- **Fecha:** 14 dic 2026

## Contexto

Los productos aún no exponen API de provisión ni de datos.

## Decisión

Los adaptadores hablan el contrato 7.2 y los servidores falsos de `dev/fakes` lo cumplen. Lo que 7.2 no fija se ha supuesto: el lote responde `{results:[{key,status,error?}]}` con `accepted`, `duplicate` o `rejected`; el resultado de Norte llega como `{tenant_id, object, key, version, occurred_at, data}`; no hay borrado, así que un `unlink` del ERP solo queda en el lineage; y Norte no recibe `tax_id` al crear el tenant, porque la matriz 9.1 no se lo permite.

## Consecuencias

Con los contratos reales solo cambian `packages/connectors` y `services/ingress/src/notices.ts`. TODO(brujula): contratos reales.
