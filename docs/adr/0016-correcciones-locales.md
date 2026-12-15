# ADR 0016: Las correcciones no las propone la IA

- **Estado:** Aceptado
- **Fecha:** 14 dic 2026

## Contexto

La definición permite que la IA proponga correcciones, pero la regla 10 impide enviarle valores reales.

## Decisión

Las propuestas de cuarentena salen de reglas fijas (signo del peso, sinónimos de unidades). Gemini solo propone mappings. Nada se aplica sin una persona, salvo los mappings con 90 % o más de confianza.

## Consecuencias

Algunas causas no tienen propuesta: un identificador fiscal no se adivina.
