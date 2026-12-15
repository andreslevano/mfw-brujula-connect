# ADR 0015: Dos cambios en el mismo segundo

- **Estado:** Aceptado
- **Fecha:** 14 dic 2026

## Contexto

La versión es `write_date`, que en la API de Odoo llega con precisión de segundos.

## Decisión

Con la misma versión, Q08 descarta solo si el contenido es idéntico. Si difiere, se procesa.

## Consecuencias

No se pierden cambios seguidos. Si llegaran desordenados dentro del mismo segundo, ganaría el último en procesarse; como siempre se relee el ERP, el contenido es el actual.
