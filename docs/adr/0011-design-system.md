# ADR 0011: Tokens provisionales

- **Estado:** Supuesto: pendiente de confirmar
- **Fecha:** 14 dic 2026

## Contexto

No hay export de Claude Design en `design-system/v1/`.

## Decisión

Se usa la paleta de partida de 13.2, marcada TODO(ds-v1). `tokens.json` genera Tailwind, el CSS y `lib/tokens.ts`; un test comprueba el contraste AA en los dos temas.

## Consecuencias

Sustituir el export es cambiar `tokens.json` y `Logo.tsx` (ver `design-system/v1/README-INSTALL.md`).
