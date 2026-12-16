# Guía del logo

El logo de Brújula es un escudo marino con la estrella náutica en blanco, hielo y acero, la aguja en verde, y el wordmark BRÚJULA en Cinzel con la línea "MOBILITY FOR WORK" en Inter tracked. Transmite solidez, garantía y respaldo, con aire institucional. La ficha de presentación está en el componente `Logo` y los archivos en `assets/Logos/`.

## Variantes

| Variante | Archivo | Cuándo |
|---|---|---|
| Completa positiva | `brujula-lockup-horizontal.png` | Documentos, propuestas, firma de correo, portadas. Sobre blanco, `bg-subtle` o `tint`. |
| Negativa | `brujula-lockup-negativo.png`, `brujula-escudo-negativo.png` | Sobre marino (`side`) y en tema oscuro. Escudo en azul. |
| Sobre azul | `brujula-lockup-sobre-azul.png` | Sobre `azul` (#20508c): portadas y fondos de presentación. |
| Solo símbolo | `brujula-escudo.png` | Avatar, cabecera compacta, app. |
| Monocroma | `brujula-escudo-mono-*.png`, `brujula-lockup-mono-*.png` | Una sola tinta: marino sobre claro, blanco sobre oscuro. Sellos, impresión a una tinta, marcas de agua. |
| Simplificado | `brujula-escudo-simplificado.png`, `-32.png`, `-16.png` | Por debajo de 40 px de alto: estrella de cuatro puntas sin anillo. Favicon. |

## Área de respeto

Deja libre un margen de **X = ¼ de la altura del escudo** en los cuatro lados. Nada entra en esa zona: ni texto, ni otros logos, ni el borde de una tarjeta. Con un escudo de 116 px, X = 29 px.

## Tamaños mínimos

- Completa con tagline: 240 px de ancho, y solo en documentos y portadas; por debajo de 480 px la línea "MOBILITY FOR WORK" deja de leerse bien.
- En la interfaz, lockup sin tagline (escudo + BRÚJULA): escudo de 32 px como mínimo.
- Escudo completo: 40 px de alto.
- Escudo simplificado: de 24 a 39 px.
- Favicon: `brujula-escudo-16.png` a 16 px.

## Lockups con la arquitectura

Escudo + filete `hielo` de 1 px + BRÚJULA en Cinzel 700. En la línea secundaria, el nombre del producto o módulo sustituye a "MOBILITY FOR WORK", en Inter 600, mayúsculas, tracking 0,3em:

- **BRÚJULA / CONNECT** en `azul`.
- **BRÚJULA / NORTE** en `norte`.
- **BRÚJULA / SUR** en `sur`.

Marcado: `span.bj-lockup` (con `.norte` o `.sur`) y la altura en `--lk`. En tema oscuro el escudo cambia solo a la versión negativa (`bj-logo-light` / `bj-logo-dark`).

Avocat, WM Suite y Manglai no forman lockup con Brújula: mantienen su propia marca y en Brújula aparecen solo como texto.

## Usos incorrectos

- Deformar o cambiar las proporciones.
- Cambiar los colores, aplicar filtros o recolorear la aguja.
- Ponerlo sobre fondos sin contraste (acero, fotos, tramas).
- Rotarlo, añadir sombras, brillos o contornos.
- Escribir BRÚJULA en otra tipografía o en minúsculas.
- Combinarlo con logos de producto o de módulo en un mismo bloque.
- Redibujar el escudo o vectorizarlo a mano: usa siempre los archivos de `assets/Logos/`.
