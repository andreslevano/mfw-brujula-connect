# Design system v1 de Brújula: cómo se instala

**Fuente:** el export de Claude Design en `claude-design/` (ADR 0022). Los tokens provisionales ya no existen.

## Actualizar el export

1. Sustituye el contenido de `claude-design/` por el export nuevo:
   - `tokens.json`, `tokens.css`, `design-system.json`;
   - `README.md`, `logo.md`;
   - `components/`, `fonts/`, `logos/`.
2. Ejecuta `npm run tokens`. El generador (`scripts/build-tokens.mjs`) hace cuatro cosas:
   - traduce cada token a las clases de rol que usan los componentes (tabla `ROLES`). Si el export trae un token nuevo, falla hasta que lo añadas a la tabla; los componentes no se renombran;
   - aplica el ADR 0022: Cinzel solo en el wordmark;
   - extrae los iconos de `components/bundle.js`;
   - copia las fuentes y los logos a `apps/console/public/`.
3. Ejecuta `npm run lint:tokens && npm test`. Comprueba:
   - que los ficheros generados y las copias están al día;
   - que no hay colores en crudo ni la paleta antigua;
   - el contraste WCAG AA de cada pareja que nombran las notas de uso, en los dos temas;
   - que los logos servidos son idénticos al export.

## Reglas

- La única fuente es `claude-design/tokens.json`. No edites a mano los ficheros generados.
- `components/bundle.css` y `bundle.js` son referencia: los componentes se escriben en React con clases de rol.
- Los logos son PNG sin vector: nunca a más de la mitad de su tamaño en píxeles. `TODO(ds-v1)`: SVG maestro.
- Ningún tamaño de texto por debajo de 13 px.
