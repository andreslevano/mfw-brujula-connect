# ADR 0017: Colecciones de Firestore que no están en 8.1

- **Estado:** Aceptado
- **Fecha:** 14 dic 2026

## Contexto

Faltaba dónde guardar la última versión de cada registro, los nonces y el avance de la carga.

## Decisión

Se añaden `record_state`, `writeback_state`, `nonces` y `initial_load/{run}/batches`. `processed_events` se guarda por consumidor, con un bloqueo temporal.

## Consecuencias

`record_state` guarda claves y hashes, nunca el dato. `nonces` y `processed_events` caducan solos (TTL en `firestore.indexes.json`).
