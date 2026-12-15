# ADR 0005: Un producto caído no bloquea el alta

- **Estado:** Aceptado
- **Fecha:** 14 dic 2026

## Contexto

Un fallo en un producto no debería dejar al cliente sin los demás.

## Decisión

Cada producto tiene su estado. Los errores se reintentan con espera creciente durante 24 horas; después pasan a `fallido` y saltan la alerta `provision_failed`.

## Consecuencias

El cliente se ve como `provision_parcial` mientras falte algún producto.
