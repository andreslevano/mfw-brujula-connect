# ADR 0022: El design system sale del export de Claude Design

- **Estado:** Aceptado
- **Fecha:** 15 dic 2026

## Contexto

La consola usaba tokens provisionales con la paleta de partida (`TODO(ds-v1)`). Ya existe el export de Claude Design en `design-system/v1/claude-design/`. Contiene:
- tokens claro y oscuro;
- componentes `bj-*`;
- fuentes;
- 14 PNG del logo, sin vector;
- 27 iconos.

## Decisión

- **Fuente:** `claude-design/tokens.json`. El generador lo traduce a las clases de rol que ya usan los componentes. La paleta provisional se elimina y `lint:tokens` la prohíbe.
- **Componentes:** se reescriben en React según `README.md` y `bundle.css`; el bundle no se distribuye.
- **Cinzel solo en el wordmark BRÚJULA.** El README del export también la usa en `page-title` y `display`; MFW decide no hacerlo, y los títulos van en Inter Tight. Si se revisa, basta con cambiar la familia de esos dos estilos.
- **Fuentes** servidas desde la app, sin pedir nada a terceros.
- **Logo:** los PNG tal cual, sin redibujar ni vectorizar, y nunca a más de la mitad de su tamaño en píxeles. El SVG maestro queda pendiente.
- **Iconos:** el set del export sustituye a lucide-react. Los que falten se piden a diseño.
- **Tema:** solo claro. Los tokens oscuros se generan igualmente para poder activarlo más adelante.

## Consecuencias

- Cambia el aspecto de la consola, el portal y la web.
- Al no tener vector, el logo tiene un tamaño máximo en pantalla.
- Si una pantalla necesita un icono que no está en el set, hay que esperar a diseño.
