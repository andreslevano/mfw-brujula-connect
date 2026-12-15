# ADR 0013: `tenant_id` provisional en el alta

- **Estado:** Aceptado
- **Fecha:** 14 dic 2026

## Contexto

El sobre exige `tenant_id`, pero `ingress` no tiene lógica de negocio y no sabe si el contacto de Odoo ya es cliente.

## Decisión

En `control.cliente` viaja `tn_odoo-mfw-partner-{id}`. El orquestador lo resuelve al definitivo, `tn_<nombre>`, y añade el id del contacto si ya está cogido.

## Consecuencias

Los eventos de ese contacto conservan el orden. En el lineage, la recepción aparece con el identificador provisional y se une al resto por `trace_id`.
