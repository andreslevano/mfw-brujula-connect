# ADR 0014: Transiciones añadidas a la provisión

- **Estado:** Aceptado
- **Fecha:** 14 dic 2026

## Contexto

La sección 5.2 no cubre la baja desde estados intermedios ni el alta posterior a una baja.

## Decisión

Desde cualquier estado se puede pasar a `revocando`; `revocado` puede volver a `pendiente` o `pendiente_manual`; un reintento fallido vuelve a `error`. `baja_completada` exige, además, las sesiones cerradas y el ERP desconectado.

## Consecuencias

La tabla vive en `packages/shared/src/provisioning.ts` y tiene tests.
