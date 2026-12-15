# ADR 0002: El alta la disparan campos de `res.partner`

- **Estado:** Supuesto: pendiente de confirmar
- **Fecha:** 14 dic 2026

## Contexto

El alta podría colgar de `res.partner` o de una línea de `sale.subscription`.

## Decisión

`x_brujula_cliente` marca al cliente y `x_brujula_soluciones` (muchos a muchos con `brujula.solucion`) dice qué contrata.

## Consecuencias

Si el disparador fuera la suscripción, cambian `services/orchestrator/src/partner.ts` y el módulo Odoo; el resto no. TODO(brujula): confirmarlo con MFW.
