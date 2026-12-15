# ADR 0009: Solo local y prd

- **Estado:** Supuesto: pendiente de confirmar
- **Fecha:** 14 dic 2026

## Contexto

No hay entorno de pruebas en la nube.

## Decisión

Todo se prueba con emuladores en `demo-brujula`. `loadRuntime` impide arrancar en local contra un proyecto real, o en prd con emuladores. En prd solo se prueba con `tn_mfw-demo`.

## Consecuencias

Lo que los emuladores no cubren (BigQuery, Secret Manager, Workflows, OIDC, IAM, Cloud Armor) se estrena en prd. Se recomienda crear `dev` antes del primer cliente real.
