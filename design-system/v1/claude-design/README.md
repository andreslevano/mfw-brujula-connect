Brújula es la plataforma de MobilityForWork (MFW) que conecta el ERP de cada cliente con las soluciones de su portafolio. Promesa: los datos del cliente llegan correctos, trazables y seguros a donde tienen que llegar, sin integraciones a medida. La metáfora es la brújula: orientación, rumbo fijo, Norte y Sur como puntos cardinales.

## Arquitectura de marca

| Nivel | Nombre | Cómo aparece |
|---|---|---|
| Plataforma | **Brújula** | Marca paraguas. Escudo + wordmark BRÚJULA. |
| Hub de integración | **Brújula Connect** | Consola de operaciones (MFW) y portal del cliente. Lockup con "CONNECT" en `azul`. |
| Módulo | **Norte** | PPWR, huella de carbono e hídrica. Acento `norte`. Lockup con "NORTE". |
| Módulo | **Sur** | EUDR, diligencia debida. Acento `sur`. Lockup con "SUR". |
| Productos conectados | Avocat, WM Suite, Manglai | Marca propia. En Brújula solo son destinos: texto plano en `bj-prod`, sin su logo y nunca en lockup con Brújula. |

## Para quién diseñamos

- **Operadores de MFW**: horas en la consola. Densidad, estados claros, acciones rápidas. Consola densa: tablas de 44 px por fila, `space-3` entre elementos.
- **Administradores de TI del cliente**: conectan su ERP y gestionan claves. Confianza y control: siempre ven qué se comparte y pueden revocar.
- **Responsables de sostenibilidad**: calidad de datos y resultados (huella, EUDR). Claridad sin jerga: el portal explica en lenguaje llano.
- **Comités que ven demos**: tiene que parecer un producto terminado. Usa las pantallas de ejemplo como punto de partida.

## Principios

1. **El estado siempre visible.** Cada cliente, producto, evento y credencial muestra su estado con `bj-pill` (forma + palabra). Un operador sabe en un vistazo qué está roto.
2. **La IA propone, una persona decide.** Toda propuesta va en `bj-ai` (borde discontinuo `ia`, rótulo, % de confianza, Aplicar/Rechazar). Nunca se presenta como dato; al aprobarse pasa a `bj-fact` con autor y hora.
3. **Lo destructivo cuesta un paso más.** Baja, revocar y descartar usan `bj-btn-danger`, abren `bj-modal` con la consecuencia en `bj-consequence` y piden escribir el identificador antes de `bj-btn-danger-solid`.
4. **Lo sensible, enmascarado.** Claves y datos personales se muestran enmascarados (`Brujula.formato.enmascarar`, últimos 4 caracteres). Nadie de MFW ve una clave en claro.
5. **Trazabilidad a un clic.** Toda fila de evento o registro abre su `bj-trace` en un `bj-drawer`.
6. **Densidad para el operador, aire para el cliente.** Consola: `bj-main`, tarjetas con `space-4`. Portal: `bj-portal` (960 px), tarjetas `bj-card-air`, `lead` de 17 px.
7. **Móvil para consultar y aprobar.** A 390 px todo funciona: navegación superior desplazable, tablas con scroll horizontal, KPIs en dos columnas. La configuración compleja se hace en escritorio.

## Voz y textos

- Español claro, válido en España y LATAM (Chile, Perú, Colombia, México). Sin anglicismos evitables: "clave", no "key"; "alta" y "baja", no "onboarding"; se mantienen los términos técnicos sin equivalente (token, ERP, SCIM, EUDR, PPWR, QAQC).
- Tuteo con el cliente ("Tu ERP", "Tú decides"). La consola habla en impersonal y con datos.
- La acción primero: "Rotar clave", "Dar de baja", "Reintentar ahora". Nunca "Clave: rotar".
- Frases cortas. Los errores dicen qué pasó y qué hacer: "El ERP devolvió 401. Revisa la clave y reanuda."
- Mayúscula solo inicial en títulos y botones. Sin signos de exclamación. Sin emojis.
- Formatos (usa `Brujula.formato`): números `1.234,5` (punto de miles también en cifras de 4 dígitos: `Intl` de es-ES no lo hace, por eso existe `formato.numero`); porcentajes `98 %` con espacio fino; fechas `1 dic 2026`; horas en 24 h `11:24` o `11:24:08`; negativos con signo menos `−2,5`.

## Color

La paleta sale del logo. El escudo da el marino (`ink`, `primary`, `side`), el azul de "MOBILITY FOR WORK" (`azul`), el acero del borde (`acero`), el hielo de la estrella (`hielo`), la niebla del fondo (`tint`) y el verde de la aguja (`activo`, `ia`). El coral (`coral`) viene de la paleta de partida porque el logo no tiene color de alerta.

- Fondo `bg`; zonas secundarias `bg-subtle`; tarjetas tintadas y hover `tint`. Texto `ink`; secundario `ink-muted`.
- Bordes decorativos `line`; bordes de controles `line-strong` (≥3:1).
- Botón primario `primary` con `on-primary`. En oscuro `primary` pasa a hielo para no desaparecer sobre la noche.
- Navegación: `side`, `side-ink`, `side-muted`; elemento activo `activo` con `on-activo`.
- Enlaces, pestaña activa y foco: `azul` / `focus`.
- Alerta: `coral` con `on-coral`, solo en contadores de incidencias y en el valor destacado de un gráfico. Nunca como texto.
- **Semánticos** (texto sobre `bg`, `tint` y su `*-soft`), siempre con palabra y forma:
  - `ok` Correcto (círculo): Activo, Entregado, Resuelto.
  - `warn` Aviso (triángulo): Aparcado, Reintentando, Clave por caducar.
  - `err` Error (cuadrado): Error, Cuarentena, Bloqueado.
  - `info` Información (anillo): Carga inicial, Manual, En curso.
  - `neutral` Neutro (guion): Revocado, Baja completada, Pendiente.
- **Módulos**: `norte` (petróleo, del agua) y `sur` (ciruela). Solo identidad: lockups, `bj-prod`, `bj-card-norte/sur`, series de gráficos. Nunca como estado. `norte` y `info` son ambos azulados: Norte nunca aparece como punto o etiqueta de estado, y la Información siempre lleva su palabra.
- **IA**: `ia` y `ia-soft` solo dentro de `bj-ai`.
- Sin degradados (ni verdes ni de ningún tipo), sin hojas ni globos terráqueos.

## Tipografía

- **Cinzel** (`display`): la letra del wordmark. Solo mayúsculas, así que se usa para títulos cortos: `page-title` (32 px) y `display` (40 px, portada y demos). Máximo 5 palabras, sin cifras. En móvil `page-title` baja a 28 px.
- **Inter Tight** (`heading`): `section-title` (20 px), `subsection` (16 px) y `kpi` (30 px, siempre `tabular-nums`).
- **Inter** (`sans`): `lead` 17, `body` 15, `body-strong` 15/600, `label` 13/600, `secondary` 13, `overline` 13 con tracking 0,12em en mayúsculas (el estilo de "MOBILITY FOR WORK").
- **JetBrains Mono** (`mono`): `code` 13 px para claves, ids, campos y hashes, dentro de `bj-code`.
- Nada por debajo de 13 px. Columnas numéricas a la derecha con cifras tabulares.
- La frase de estado de una vista va en `lead` bajo el título, no en el título: "Resumen" + "6 clientes conectados, 2 requieren atención."

## Forma, espacio y capas

- Espaciado en múltiplos de 4: `space-1` (4) … `space-16` (64).
- Radios: `radius-md` 8 px en controles, `radius-lg` 12 px en tarjetas y modal, `radius-sm` 4 px en código y clasificación, `radius-pill` en etiquetas.
- Bordes de 1 px (`border-width`). Sombras solo en `bj-drawer` (`shadow-drawer`), `bj-modal` (`shadow-modal`) y `bj-toast` (`shadow-toast`).
- Objetivo táctil mínimo `touch-target` (44 px). Los botones pequeños (32 px) amplían su área a 44.
- Foco: anillo sólido de 2 px `focus` con 2 px de separación, ≥3:1 sobre todas las superficies; en la navegación el anillo es `activo`.
- Movimiento mínimo: solo indicadores de carga, y se anulan con `prefers-reduced-motion`.

## Iconografía

Set propio en `assets/Iconos/` y en `Brujula.icon()`: 24 × 24, trazo 1,5 px, extremos y uniones redondeados, sin relleno. Dominio (18): cliente, producto, conexion, evento, cuarentena, aparcado, token, llave, escudo, auditoria, conciliacion, tarea, ia, alta, baja, reintentar, rotar, revocar. Utilidad (9, añadidos para los componentes): cerrar, chevron, check, mas, buscar, menu, alerta, ojo, flecha. 20 px por defecto, 16 px en botones pequeños y etiquetas. El icono acompaña al texto; solo icono exige `aria-label`. El icono `ia` (aguja en círculo discontinuo) marca exclusivamente propuestas de la IA.

## Accesibilidad

- WCAG 2.2 AA en ambos temas: todo par de texto de los tokens llega a 4,5:1 sobre los fondos que nombra su nota; bordes de control, foco e iconos con significado a 3:1.
- Los estados se distinguen en escala de grises por la forma del marcador y la palabra.
- Excepción conocida: `coral` sobre `bg` claro (2,7:1). Por eso nunca va solo: lleva su cifra escrita o texto `on-coral` encima.
- Todo funciona a 390 px de ancho.

## Cómo construir con el sistema

- Carga `tokens.css`, `components/bundle.css` y `components/bundle.js` (sin dependencias; expone `window.Brujula`). Pon `data-theme="light"` o `"dark"` en `<html>`.
- Las clases llevan prefijo `bj-`. Compón las pantallas como en `PantallaResumen` y `PantallaPortal`; no añadas colores ni tamaños sueltos.
- Logo: usa los archivos de `assets/Logos/` y la "Guía del logo". Nunca redibujes el escudo.
