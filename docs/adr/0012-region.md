# ADR 0012: Gemini fuera de Madrid

- **Estado:** Supuesto: pendiente de confirmar
- **Fecha:** 14 dic 2026

## Contexto

Todo va en `europe-southwest1`, pero no está confirmado que Gemini se ofrezca allí.

## Decisión

Vertex AI usa `europe-west1` por defecto (variable `vertex_location`). Solo recibe nombres de campo y ejemplos enmascarados. Workflows sigue en Madrid, con su variable por si hiciera falta moverlo.

## Consecuencias

TODO(brujula): confirmar región y modelo.
