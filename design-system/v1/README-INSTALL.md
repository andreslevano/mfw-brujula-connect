# Design system v1 de Brújula: cómo sustituir los tokens provisionales

Estado: **provisional**. `tokens.json` usa la paleta de partida de la sección 13.2 de la definición. Todo lo pendiente está marcado `TODO(ds-v1)`.

## Instalar el export de Claude Design

1. Copia el export en esta carpeta: `README.md`, `tokens.json` y el logo (`logo.svg`).
2. Comprueba que `tokens.json` mantiene las claves de `color.light` y `color.dark`. Si el export usa otros nombres, renómbralos aquí, no en los componentes: cada clave es una clase de rol (`bg-surface`, `text-text-muted`…).
3. Genera los ficheros derivados con `npm run tokens`. Se reescriben:
   - `apps/console/tailwind.config.ts`
   - `apps/console/src/styles/globals.css`
   - `apps/console/src/lib/tokens.ts`
4. Sustituye el símbolo provisional en `apps/console/src/components/brand/Logo.tsx`.
5. Si cambian las familias tipográficas, instala su paquete `@fontsource-variable/*` y cambia los imports de `apps/console/src/app/layout.tsx`.
6. Ejecuta `npm run lint:tokens && npm test`: se comprueban los ficheros generados, los colores en crudo y el contraste WCAG AA de las parejas de texto y fondo.

## Reglas

- `tokens.json` es la única fuente. No edites a mano los ficheros generados.
- Ningún tamaño de texto por debajo de 13 px.
- Nada de hex, `rgb()` ni paletas por defecto de Tailwind en componentes.
