# Diseño: design system en toda la consola y conexiones configurables

**Estado:** aprobado (revisión 3). Implementación en curso, en el orden de la Parte 3.
**Revisión 2:** el design system pasa a salir del export de Claude Design (`design-system/v1/claude-design/`); se incorporan las respuestas 1 a 3.
**Revisión 3:** respuestas 4 a 7, Cinzel confirmado y valores por defecto para el resto de preguntas.
**Revisión 4 (16 dic 2026):**
- La Parte 1 (design system) sigue vigente.
- La Parte 2, en lo que toca a dueños, permisos y catálogo, y la Parte 3 (plan por PRs) quedan sustituidas por `PLATAFORMA-MULTICLIENTE.md`, el modelo multicliente propuesto.
**Fecha:** 15 dic 2026 · **Rama:** `feature/diseno-ds-y-conexiones` → `dev`
**Alcance:** dos requisitos nuevos sobre la v1 en producción. Brújula está en prd: todo va por ramas y PR a `dev`, nada se despliega desde una sesión de desarrollo.

El requisito 2 cambia la sección 16 de la definición, que dejaba fuera de la v1 el editor de modelo y contratos. **Decidido:** la definición pasa a v1.3, con un ADR por cambio:

| ADR | Decisión |
| --- | --- |
| 0021 | Conexiones configurables: sistemas, conexiones versionadas, publicación y rollback |
| 0022 | El design system sale del export de Claude Design; Cinzel solo en el wordmark; solo tema claro con el oscuro ya generado |
| 0023 | Modelo de colas: topic de entrega por destino con DLQ compartida y disyuntor |
| 0024 | Alcance de los destinos: Avocat, Norte y webhook genérico reciben datos; Sur, WM Suite y Manglai, solo provisión |

---

## Parte 1. Design system en toda la consola

### 1.1 Fuente de verdad

**Fuente:** `design-system/v1/claude-design/`, exportado de Claude Design. Sustituye a los tokens provisionales, y la paleta de partida de la §13.2 (`#00463C`, `#E6F5C8`, `#FF6F59`) desaparece del código.

| Pieza del export | Qué es | Cómo se usa |
| --- | --- | --- |
| `tokens.json` | 40 colores con valor claro y oscuro, tipografía, espaciado, radios, sombras, bordes, tamaños, capas | Única fuente de los ficheros generados |
| `tokens.css` | Las mismas variables en CSS | Solo de referencia, para comprobar que el generador produce lo mismo. No se carga |
| `README.md` | Principios, voz, color, tipografía, iconos, accesibilidad | Reglas de construcción; se resumen en `CLAUDE.md` |
| `components/bundle.css` | Componentes `bj-*` | Referencia visual de cada componente. **No se distribuye**: se reescribe en React con clases de rol |
| `components/bundle.js` | 27 iconos propios y utilidades de formato | Se portan los trazados de los iconos a un componente `Icon` |
| `fonts/` | Cinzel, Inter Tight, Inter, JetBrains Mono (woff2, variables) | Servidas desde la app: el generador las copia a `public/fonts` y declara su `@font-face` |
| `logos/` + `logo.md` | 14 PNG y la guía | Se usan tal cual, sin redibujar ni vectorizar |
| `design-system.json` | Índice del proyecto de Claude Design | No se usa en ejecución |

**Paleta:** marino `#13263e` (`ink`, `primary`, `side`) y azul `#20508c` (`azul`, `focus`, `primary-hover`), más el resto de `tokens.json`:
- `acero` y `hielo`;
- semánticos `ok`, `warn`, `err`, `info`, `neutral` con su `*-soft`;
- módulos `norte` y `sur`;
- `ia` y `ia-soft`;
- `coral`, solo en contadores.

**La maqueta** (`docs/definicion/maqueta-brujula-connect.html`) es la referencia de disposición, navegación, textos y estados. Sus colores son los de la paleta antigua y **no** se copian.

### 1.2 Instalación (según `README-INSTALL.md`)

1. **Nuevo generador.** `scripts/build-tokens.mjs` lee `claude-design/tokens.json`, que tiene otro formato (lista de tokens con `value.light` y `value.dark`), y lo traduce a las claves de rol que usan los componentes. El `tokens.json` provisional se borra.
2. **Tabla de correspondencias** en el propio generador, para no renombrar clases en cien ficheros:

   | Rol de hoy | Token del export |
   | --- | --- |
   | `bg`, `surface` | `bg` |
   | `surface-muted` | `bg-subtle` |
   | `text`, `text-muted` | `ink`, `ink-muted` |
   | `border`, `border-strong` | `line`, `line-strong` |
   | `action-primary`, `-hover`, `on-action-primary` | `primary`, `primary-hover`, `on-primary` |
   | `nav`, `nav-hover`, `nav-text`, `nav-muted` | `side`, `side-hover`, `side-ink`, `side-muted` |
   | `nav-active`, `on-nav-active` | `activo`, `on-activo` |
   | `alert`, `on-alert` | `coral`, `on-coral` |
   | `success-*`, `warning-*`, `danger-*`, `info-*` | `ok`, `warn`, `err`, `info` y su `*-soft` |
   | `accent`, `on-accent` | `tint`, `ink` (el verde lima desaparece) |
   | `surface-inverse`, `text-inverse` | `side`, `side-ink` |
   | `chart-bar`, `chart-peak` | `azul`, `coral` |
   | `focus`, `scrim` | `focus`, `scrim` |
   | **Nuevos** | `tint`, `azul`, `acero`, `hielo`, `side-line`, `neutral`, `neutral-soft`, `norte`, `norte-soft`, `sur`, `sur-soft`, `ia`, `ia-soft` |

   También se generan espaciado, radios (`sm` 4, `md` 8, `lg` 12, `pill`), sombras (`drawer`, `modal`, `toast`), `touch-target` de 44 px, capas y la escala tipográfica:
   - `page-title` 32 px (28 en móvil), `section-title` 20, `subsection` 16, `kpi` 30;
   - `lead` 17, `body` 15, `label`, `secondary`, `overline` y `code`, todos de 13.
3. **`npm run tokens`** regenera `tailwind.config.ts`, `globals.css` y `tokens.ts`.
4. **Los dos temas se generan** (`:root` y `[data-theme="dark"]`), pero la app fija `data-theme="light"` y no tiene selector. Activar el oscuro más adelante es quitar ese atributo fijo y añadir el selector. El test de contraste comprueba los dos.
5. **`lint:tokens`** añade tres comprobaciones:
   - ningún hex de la paleta antigua en el código;
   - `coral` nunca como color de texto;
   - `norte`, `sur` e `ia` nunca en componentes de estado.
6. **`CLAUDE.md`** se actualiza: tokens nuevos, iconos propios en lugar de lucide y solo tema claro.

### 1.3 Logo y favicon

Todo según `logo.md`. Los PNG se copian a `apps/console/public/brand/` sin modificar: ni redimensionar, ni recolorear, ni vectorizar.

| Sitio | Variante | Tamaño |
| --- | --- | --- |
| Barra lateral de la consola (fondo `side`) | Lockup en la interfaz: `brujula-escudo-negativo.png` + filete `hielo` 1 px + BRÚJULA en Cinzel 700 + "CONNECT" en Inter 600, mayúsculas, tracking 0,3em | Escudo de 32 px, el mínimo |
| Cabecera del portal y de la web (fondo claro) | El mismo lockup con `brujula-escudo.png`; "CONNECT" en `azul` | Escudo de 40 px |
| Barra superior móvil (390 px) | El mismo lockup de la barra lateral | Escudo de 32 px |
| Login, registro, pendiente | `brujula-lockup-horizontal.png` | ≥ 240 px de ancho |
| Favicon | `brujula-escudo-16.png` (35 × 42 px) y `brujula-escudo-32.png` (55 × 68 px). No son cuadrados: se sirven tal cual y la cabecera los declara con su tamaño real, sin recortar ni rellenar el PNG. Se borra `icon.svg` | 16 y 32 px |

- El área de respeto (¼ de la altura del escudo) se deja con padding en el componente `Lockup`, y un test lo comprueba en el DOM.
- `Logo.tsx` pasa a ser `Lockup` (`variant: 'claro' | 'negativo'`), con `next/image`, `alt="Brújula"` y el texto del wordmark marcado como decorativo para no leerlo dos veces.
- Avocat, WM Suite y Manglai aparecen solo como texto (`bj-prod`), nunca junto al logo.
- **Sin SVG (decidido).** Se usan los PNG y **nunca se muestran a más de la mitad de su tamaño en píxeles**, para que se vean nítidos en pantallas 2x. El componente `Lockup` rechaza en desarrollo un tamaño mayor, y un test recorre todos los usos:

  | Archivo | Píxeles | Máximo en pantalla | Uso previsto |
  | --- | --- | --- | --- |
  | `brujula-escudo-negativo.png` | 97 × 123 | 48 × 61 | 32 px de alto en la barra lateral |
  | `brujula-escudo.png` | 249 × 313 | 124 × 156 | 40 px en cabeceras |
  | `brujula-lockup-horizontal.png` | 865 × 313 | 432 × 156 | 280 px de ancho en login |

- El SVG maestro queda como `TODO` en la definición v1.3.

### 1.4 Tipografía

- Las cuatro familias se sirven desde la app: el generador copia `claude-design/fonts/` a `public/fonts` y declara su `@font-face` a partir de `tokens.json`. Se quitan `@fontsource-variable/*` y nada se pide a Google Fonts.
- **Cinzel solo en el wordmark BRÚJULA**, como indicas.
  - El README del export también la usa en `page-title` y `display`. Sigo tu indicación: `page-title` va en Inter Tight 32 px.
  - Lo recojo en el ADR por si se revisa.
- **Inter Tight:** títulos y KPI. **Inter:** texto. **JetBrains Mono:** ids, claves, campos y hashes, en el componente `Code`.

### 1.5 Iconos

- El export trae su propio set (27 iconos de 24 × 24, trazo 1,5 px): 18 de dominio (cliente, producto, conexión, evento, cuarentena, token, ia…) y 9 de utilidad.
- Un componente `Icon` con esos trazados, sacados de `bundle.js` por el generador, y **sin `lucide-react`** (decidido, D8). Si una pantalla necesita un icono que no está en el set, se lista en el PR y se pide a diseño. La navegación lateral va sin iconos, como la maqueta.
- El icono `ia` se reserva para propuestas de la IA.

### 1.6 Componentes

En `apps/console/src/components/ui`, en React, con clases de rol. Cada uno replica su clase `bj-*` de `bundle.css`, con la comparación en el PR.

| Grupo | Componentes (clase de referencia) |
| --- | --- |
| Estructura | `Shell` (`bj-app`, `bj-side`, `bj-side-mobile`, `bj-top`, `bj-main`, `bj-portal`), `NavGroup` y `NavItem`, `PageHead` (`bj-head`, `bj-page-title`, `bj-lead`), `Section` |
| Acciones | `Button`: primario, secundario, fantasma, peligro, peligro sólido, pequeño (área de 44 px) e icono |
| Formularios | `Field` (`bj-field`, `bj-help`, `bj-error`), `Input`, `Select`, `Checkbox`/`Switch`, `Textarea`, `Secret` (`bj-secret`: solo escritura, enmascarado) |
| Datos | `Table` y `TableDense` (filas de 44 px, cifras a la derecha, scroll horizontal en móvil), `Kpis`, `Facts` (`bj-fact`, `bj-props`), `Code`, `Mask`, `Tag` (`bj-tag-pii`, `-flow`, `-com`), `Prod` |
| Estado | `Pill` (marcador con forma + palabra: círculo, triángulo, cuadrado, anillo, guion), `Count` (coral, con cifra), `Progress`, `Meter`, `Gauge` |
| Capas | `Modal` (`bj-modal`, `bj-consequence`, `bj-confirm`: escribir el identificador antes de una acción destructiva), `Drawer`, `Toast` |
| Navegación interna | `Tabs`, `Steps` (`bj-steps`, para el editor de conexiones), `Seg` (selector de vista), `Chips` y `Filters` |
| Estados de pantalla | `Empty`, `ErrorState`, `Skeleton` (`bj-skel`) |
| IA y trazabilidad | `AiProposal` (`bj-ai`: borde discontinuo, confianza, Aplicar/Rechazar), `Trace` (`bj-trace`), `Route` (`bj-route`) |
| Gráficos | `Bars`, `Chart`, `Legend` (barras del Resumen) |

Además:
- `loading.tsx` y `error.tsx` en cada sección de la consola y del portal;
- `prefers-reduced-motion` en los indicadores de carga;
- foco con anillo `focus` de 2 px separado 2 px (`activo` en la navegación).

### 1.7 Paridad con la maqueta

| Tema | Maqueta | Consola hoy | Propuesta |
| --- | --- | --- | --- |
| Grupos del menú | Operación · Modelo de datos · Control | Operación · Datos · Control | Igual que la maqueta, con "Sistemas" y "Conexiones" en Modelo de datos |
| Portal | "Mi conexión" | "Conexión y datos" | Igual que la maqueta |
| Textos de cabecera | Título + frase de estado | Parecidos | Los de la maqueta, con la frase de estado en `lead` |
| Alta de cliente, Conciliación, Uso y facturación | Pantallas propias | No existen (§16) | Pregunta 8 |
| Productos solo de provisión | — | — | Sur, WM Suite y Manglai con la etiqueta "Solo provisión" (Parte 2) |

**Web comercial:** usa los mismos tokens, así que cambia de paleta con el PR 1 y gana el lockup.

### 1.8 Accesibilidad y revisión visual

- **WCAG 2.2 AA.** El test de contraste recorre los pares que nombra cada nota de uso de `tokens.json`, en los dos temas.
  - Excepción documentada: `coral` sobre `bg` (2,7:1). Por eso nunca va como texto y siempre lleva cifra.
- **Teclado:** foco visible y orden lógico; `Modal` y `Drawer` atrapan el foco y lo devuelven. Nada por debajo de 13 px. Todo funciona a 390 px.
- **`scripts/screenshots.mjs`** (Playwright, contra el entorno local con la semilla): todas las pantallas de consola, portal y web, a 1.280 y 390 px, más los estados de vacío, carga y error forzados. Pasa **axe-core** en cada pantalla y falla con cualquier infracción seria o crítica.
- **Job de CI** en cada PR: capturas de `dev` (antes) y de la rama (después). Pregunta 5 sobre cómo publicarlas.

---

## Parte 2. Conexiones configurables

### 2.1 Qué cambia y qué no

| Hoy, en código | Pasa a configuración |
| --- | --- |
| El origen de datos es el Odoo del cliente (`tenants/{t}/erp_connection/current`) | **Sistema** de tipo `odoo19`, dueño el cliente |
| Destinos: Avocat y Norte, según `tenant.contracted` ∩ `DATA_CONTRACTS` | **Conexión** del cliente: 1 origen → N destinos |
| Campos por producto: `DATA_CONTRACTS` | Contrato por destino y objeto en la versión publicada |
| Mapping: `mappings/{tenant}_{objeto}_{producto}` | Mapping por destino dentro de la versión |
| Resultados de vuelta: `RETURN_CONTRACTS` (Norte → huella) | "Devoluciones" por destino |
| Disparador: aviso del módulo Odoo | Aviso (webhook) o sondeo programado |

**No cambia:**
- El plano de control: altas, bajas y provisión de cuentas desde Odoo MFW (flujos A y D). Pregunta 1.
- Las reglas Q01–Q09, la cuarentena, el aparcado, el lineage y las tres barreras anti-eco.
- La regla de que en Odoo solo se escriben campos `x_brujula_*`.

**Sin redespliegue** vale para sistemas y conexiones. Un **tipo** de conector nuevo es código: un plugin que entra con un PR y un despliegue.

### 2.2 Catálogo de tipos (plugins)

`packages/connectors/src/catalog/`. Cada tipo exporta un objeto que cumple esta interfaz:

```ts
interface ConnectorType<C> {
  id: string;                        // 'odoo19', 'avocat', 'generic_webhook'…
  roles: ('source' | 'target')[];
  configSchema: z.ZodType<C>;        // el formulario de la consola se genera de aquí
  auth: AuthMethod[];                // 'api_key' | 'oauth_client_credentials' | 'hmac' | 'none'
  entities: { read?: Entity[]; deliver?: Entity[]; returns?: Entity[] };
  test(sys: SystemRuntime): Promise<TestResult>;
  // origen
  read?(sys, entity, cursor): AsyncIterable<SourceRecord[]>;
  sample?(sys, entity, n): Promise<SourceRecord[]>;   // para mapping y simulación
  writeback?(sys, entity, records): Promise<void>;    // solo x_brujula_*
  // destino
  deliver?(sys, ctx, entity, records, idempotencyKey): Promise<DeliveryResult>;
  exists?(sys, ctx, entity, key): Promise<boolean>;   // dependencias (BOM → material)
}
```

| Tipo | Papel | Implementación |
| --- | --- | --- |
| `odoo19` | Origen; también devuelve resultados | El `OdooClient` y el lector de hoy (JSON-2), detrás de la interfaz |
| `avocat`, `norte` | Destinos | Los adaptadores de entrega del contrato 7.2 de hoy |
| `sur`, `wm_suite`, `manglai` | **Solo provisión** | Sin API de datos en la v1 (decidido). Siguen con la provisión de cuentas de hoy y las tareas manuales de Manglai. En el catálogo no se pueden elegir como destino de una conexión: el selector los muestra desactivados con la etiqueta "Solo provisión" y la explicación "Sin API de datos. Cuando exponga un endpoint, se conecta con un webhook firmado". No se construye un destino de tareas manuales. |
| `generic_webhook` | Destino | `POST` JSON por lotes a una URL HTTPS, firmado con HMAC (cabeceras, ventana de 5 min y nonce, como la entrada). Sale por la IP fija del NAT, con la protección SSRF de `safe-fetch` y una lista de dominios permitidos (pregunta 4). Es también la vía por la que Sur, WM Suite o Manglai recibirán datos si un día exponen un endpoint |

### 2.3 Modelo de datos (Firestore)

Esquemas zod en `packages/shared/src/db.ts` y acceso siempre con `Db`. Ningún secreto: solo `secret_ref`.

```
systems/{systemId}
  type, name, owner: {kind:'mfw'} | {kind:'client', tenant_id}
  config: {...}                       // según configSchema del tipo; sin secretos
  auth: { method, secret_ref, expires_at, rotated_at, last_test: {at, ok, latency_ms, error} }
  status: 'activo' | 'desactivado', created_*, updated_*, rev

connections/{connectionId}
  tenant_id, name, source_system_id
  published_version: number | null, draft_version: number | null
  status: 'borrador' | 'publicada' | 'desactivada', rev
  versions/{n}
    state: 'borrador' | 'validada' | 'publicada' | 'sustituida'
    spec: ConnectionSpec              // abajo
    spec_sha256, validation: {at, by, report}, published: {at, by} | null, created_*
  targets/{targetId}                  // estado de ejecución, fuera de las versiones
    enabled, enabled_by, enabled_at, breaker: {state, failures, open_until}
    last_run_at, last_ok_at, last_error, counts_24h

config_epoch/{tenantId}               // se incrementa al publicar: invalida cachés
```

```ts
type ConnectionSpec = {
  objects: MasterEntity[];                          // material, proveedor, bom, almacen…
  trigger: { kind: 'webhook' } | { kind: 'poll'; every_minutes: number };
  targets: Array<{
    target_id: string;                              // estable entre versiones
    system_id: string;
    objects: Array<{
      entity: MasterEntity;
      fields: string[];                             // contrato: solo esto sale
      filters: Array<{ field: string; op: 'eq'|'ne'|'in'|'not_in'|'exists'|'gt'|'lt'; value?: unknown }>; // AND
      mapping: MappingField[];                      // origen → canónico (lo de hoy)
    }>;
    returns: Array<{ entity: Entity; writeback: Record<string, `x_brujula_${string}`> }>; // canónico → origen
  }>;
};
```

**Decisiones del modelo:**
- Los productos MFW son **sistemas de MFW compartidos**: hay un único "Avocat", y cada cliente tiene su cuenta en él gracias a la provisión. Pregunta 3.
- El Odoo del cliente es un sistema suyo. El portal sigue registrándolo como hoy: crea o actualiza su sistema, pero no toca conexiones.
- **Credenciales:**
  - Solo en Secret Manager, con el nombre `sys-{systemId}-{tipo}`.
  - Se escriben y nunca se leen desde la consola: la única acción es "Sustituir credencial".
  - Caducidad y rotación a 90 días, como las claves de ERP. El job de rotación se generaliza a cualquier sistema cuyo tipo sepa rotar.
  - En IAM, condición por el prefijo `sys-`, igual que hoy con `erp-`.
- **Activar o desactivar un destino** es estado de ejecución (`targets/{id}`), no una versión. Lo puede hacer un operador sin publicar nada.

### 2.4 Ciclo de vida

```
borrador ──validar──▶ validada ──publicar──▶ publicada ──(se publica otra)──▶ sustituida
   ▲                     │                       │
   └──── cualquier edición crea un borrador nuevo ┘      rollback = volver a publicar la anterior
```

- **Validar:**
  - Esquema y referencias: los sistemas existen y el tipo admite el objeto en ese sentido.
  - El contrato solo usa campos del modelo canónico, y los filtros usan campos y tipos válidos.
  - Cada campo obligatorio de Q02–Q06 tiene mapping.
  - Se lee una muestra del origen (`sample`), se canoniza y se pasan Q01–Q09.
  - Resultado: un informe por destino y objeto. La versión queda congelada con su `spec_sha256`.
- **Publicar** (solo `mfw_admin`), en una transacción:
  - `published_version = n`;
  - la anterior pasa a `sustituida`;
  - se incrementa `config_epoch/{tenant}`;
  - se audita.
- **Rollback:** un clic. Vuelve a publicar la última `sustituida`, sin contenido nuevo, y también se audita.
- **Solo corre lo publicado.** Una conexión sin versión publicada no mueve datos.

### 2.5 Runtime

**Quién lee la configuración (decidido).** Un único modelo, leído por `orchestrator`, `erp-connector` y `pipeline` con la misma librería y con la versión fijada en cada evento:

- `ConfigStore` en `packages/shared`, con la versión publicada por cliente.
- La caché vive en memoria, con un listener de Firestore sobre `config_epoch/{tenant}`, más un TTL de 60 s por si se pierde el listener.
- La usan:
  - `erp-connector`: qué objetos leer y qué disparador usar;
  - `pipeline`: mapping, filtros, contratos, destinos y devoluciones;
  - `orchestrator`: un job nuevo `/jobs/poll-sources`, cada minuto, que decide qué conexiones toca sondear y pide la lectura.

**Versión fijada por evento.** El sobre lleva `connection_id` y `config_version` desde que entra el evento. Un mensaje que se reintenta más tarde se procesa con la versión con la que entró, no con una a medio publicar. Se añaden dos campos opcionales al sobre 6.1.

**Reparto independiente.** Hoy el `pipeline` entrega a todos los productos dentro del mismo mensaje y, si uno falla, relanza el error y Pub/Sub repite el mensaje entero. Propuesta (pregunta 2):

1. El `pipeline` canoniza y pasa QAQC una vez.
2. Por cada destino activo, aplica filtros y contrato y publica un mensaje en el topic nuevo **`data.delivery`**:
   - atributos `tenant_id`, `connection_id`, `target_id` y `config_version`;
   - clave de orden `{target_id}:{objeto}:{clave}`.
3. La suscripción `data.delivery-pipeline` entrega a ese destino. Si falla, solo se repite ese mensaje, y su clave de orden solo bloquea ese destino y ese documento.
4. **Disyuntor por destino.** Tras 5 fallos seguidos se abre durante 5 minutos. Mientras está abierto, los mensajes de ese destino van a **aparcados** (el mecanismo de 24 h de hoy) en lugar de reintentarse en bucle. El job de aparcados los recupera.
5. Al décimo intento, `data.delivery-dlq`, con el `target_id` en los atributos.

**Condiciones del modelo de colas (decidido, ADR 0023):**

| Condición | Cómo se cumple |
| --- | --- |
| Disyuntor por destino | Paso 4: estado en `connections/{c}/targets/{t}.breaker`, que comparten todas las instancias |
| Orden por (destino, clave de objeto) | Clave de orden de Pub/Sub `{target_id}:{objeto}:{clave}` en `data.delivery`. Un fallo solo frena esa clave en ese destino |
| Métricas y alertas por destino | Métricas de log con la etiqueta `target_id`: entregas correctas y fallidas, latencia, mensajes en la DLQ y aperturas del disyuntor. Una alerta cuando se abre el disyuntor y otra cuando la DLQ de un destino supera 0 durante 15 min |
| Reenvío de la DLQ filtrable por destino | La DLQ no se reenvía en bloque. Una suscripción de extracción `data.delivery-dlq-replay` alimenta la pantalla "Cola de fallidos", donde se filtra por cliente, conexión y destino y se reenvía lo seleccionado a `data.delivery`. Lo hace `mfw_operator` o `mfw_admin`, y queda auditado |

No se crean suscripciones por destino en ejecución: Terraform sería dueño a medias y los permisos IAM, dinámicos.

**Idempotencia y anti-eco:**
- `Idempotency-Key = hash(attemptId, tenant, target_id, objeto, clave, sha)`.
- `record_state.delivered` pasa a indexarse por `target_id`. En lo migrado, `target_id` es el nombre del producto (`avocat`, `norte`), así que las claves salen idénticas a las de hoy.
- Las tres barreras anti-eco no cambian.

**`tenant_id` en cada salto:**
- El sobre coincide con la credencial (Q01, como hoy).
- `connection.tenant_id` coincide con el evento.
- El sistema de origen es del cliente.
- Cada destino es un sistema de MFW o del mismo cliente.
- Al entregar, el adaptador recibe el `tenant_id` del evento, nunca el del cuerpo.

**Devoluciones (flujo C):** el resultado entra por `/hooks/product/{product}` como hoy. El `pipeline` busca en la conexión publicada qué devolución lo acepta y escribe en el origen con `writeback`, solo en `x_brujula_*`.

### 2.6 Pantallas

| Pantalla | Contenido | Roles |
| --- | --- | --- |
| **Sistemas** (lista) | Tipo, dueño, host, estado de la credencial (vigente, caduca en N días, sin credencial), última prueba | Ver: todo el personal |
| **Sistema** (crear/editar) | Formulario generado del `configSchema`, "Sustituir credencial" (solo escritura), "Probar conexión" | Crear, editar y sustituir credencial: `mfw_admin`. Probar: `mfw_admin` y `mfw_operator` |
| **Conexiones** (lista global y pestaña en la ficha del cliente) | Por destino: activo o no, última ejecución, errores 24 h, pendientes (aparcados, cuarentena, cola de fallidos) | Ver: todo el personal |
| **Editor de conexión** (pasos) | 1. Origen y disparador · 2. Objetos · 3. Destinos: por destino, objetos, campos del contrato, filtros y mapping con vista previa enmascarada y propuesta de IA · 4. Validar (informe QAQC) · 5. Simulación (qué recibiría cada destino, enmascarado, sin enviar) · 6. Publicar (diferencias con lo publicado) | `mfw_admin` |
| **Versiones** | Lista, diferencias y rollback | Rollback: `mfw_admin` |
| **Destinos en ejecución** | Activar o desactivar destino, reintentar, reprocesar cuarentena | `mfw_operator` y `mfw_admin` |
| **Historial** | Ejecuciones y lineage por conexión, desde BigQuery, sin payloads | Todo el personal |

`client_admin` no ve nada de esto en la v1.

**Permisos nuevos** en `permissions.ts`:
- `sistemas.gestionar` y `conexiones.editar`: admin;
- `conexiones.publicar`: admin;
- `conexiones.operar`: admin y operador.

**IA:** solo recibe nombres de campo y ejemplos pasados por `maskSample`, como hoy. Solo propone mappings; nunca cambia datos ni publica.

**Simulación:**
- Usa `sample` del origen (lectura, sin escribir) y el mismo código del `pipeline` hasta justo antes de `deliver`.
- Muestra el resultado enmascarado con `maskSample`, más los recuentos de filtrados, cuarentena y entregables por destino.
- No guarda payloads.

### 2.7 Auditoría

- **Tabla nueva** en BigQuery `audit.config_changes`, de solo inserción como el lineage. Columnas:
  - `ts`, `actor`, `role`;
  - `object_type` (sistema, conexión, destino);
  - `object_id`, `tenant_id`, `version`, `action`;
  - `before_sha256`, `after_sha256`;
  - `diff`: JSON sin secretos; las credenciales aparecen como "sustituida".
- **El lineage** gana tres columnas opcionales: `connection_id`, `target_id` y `config_version`. El test de consistencia del esquema se actualiza.
- **Terraform:** la tabla nueva, las columnas, `data.delivery` y su DLQ, el job `poll-sources` y la condición IAM `sys-`. Lo aplica la persona que despliega, no esta sesión.

### 2.8 Migración

1. **Semilla idempotente**: la acción de `mfw_admin` "Migrar flujos a conexiones", con su endpoint interno. Por cada cliente:
   - un sistema `odoo19` a partir de `erp_connection` (mismo `secret_ref`, sin copiar secretos);
   - sistemas MFW `avocat` y `norte`, una sola vez, con las URL de hoy;
   - una conexión con destinos = productos contratados ∩ {avocat, norte};
   - contratos de `DATA_CONTRACTS`, mappings de `mappings/…` y devoluciones de `RETURN_CONTRACTS`;
   - `target_id` igual al nombre del producto;
   - publicada como versión 1 por el actor `migración`.
2. **Clientes nuevos:** el alta (flujo A) crea la conexión con la misma plantilla y la publica.
3. **Interruptor por cliente:** `tenants/{t}.runtime: 'legado' | 'conexiones'`. Por defecto `legado` hasta que pasa la prueba de paridad. Se cambia cliente a cliente y se puede volver atrás.
4. **Prueba de regresión** en integración. Los flujos B, C y E se ejecutan con los mismos datos en `legado` y en `conexiones`, y se comparan:
   - cuerpos y claves de idempotencia que reciben Avocat y Norte falsos;
   - escrituras en Odoo;
   - cuarentena y aparcados;
   - resultados del lineage, salvo los campos nuevos.

   Tienen que ser idénticos.
5. Cuando todos los clientes están en `conexiones` y pasa un ciclo sin incidencias, un PR posterior borra el camino `legado`, `DATA_CONTRACTS` como fuente de ejecución y `mappings/`.

### 2.9 Riesgos

| Riesgo | Mitigación |
| --- | --- |
| Una conexión mal configurada envía datos de un cliente a un destino indebido | Destinos solo de MFW o del propio cliente; contrato mínimo; validación y simulación obligatorias antes de publicar; solo admin publica; auditoría con diferencias |
| Fuga por el destino genérico (SSRF, exfiltración) | Solo HTTPS, lista de dominios permitidos, `safe-fetch` contra IPs privadas, salida por IP fija y firma HMAC |
| Romper el comportamiento de hoy | Interruptor por cliente, prueba de paridad y `target_id` igual al producto para mantener las claves |
| Versiones distintas a la vez en mensajes en vuelo | Versión fijada en el sobre |
| Un destino caído satura reintentos | Disyuntor por destino, aparcado y alerta por destino |
| Coste y complejidad de los listeners | Un listener por instancia y cliente activo, con TTL de respaldo |
| Alcance: varias semanas de trabajo y cambio de la definición | PRs pequeños; el design system va en paralelo; la definición pasa a v1.3 con ADRs |
| Más pantallas de administración sobre Next 14, que tiene avisos sin parche (ADR 0020) | Recomendación: actualizar Next antes del PR 7 |

---

## Parte 3. Plan por PRs

> **Sustituida** por el §9 de `PLATAFORMA-MULTICLIENTE.md`. Se conserva como historia: los PRs DS 1 (#3) y el de invitaciones (#5) ya están en `dev`.

Cada PR sale de `dev`, pasa `npm run verify` y se revisa antes de fusionarse. No se despliega nada desde aquí.

| PR | Contenido | Hecho cuando |
| --- | --- | --- |
| **0. Diseño** (#1) | Este documento, definición v1.3 y ADRs 0021–0024 | Aprobado por ti |
| **1. DS: fundamentos** | Export de Claude Design en el repo; generador nuevo con la tabla de correspondencias (§1.2); temas claro y oscuro generados, claro fijo; fuentes servidas desde la app; logos y favicon (§1.3); componente `Icon` y retirada de lucide; `lint:tokens` ampliado; `CLAUDE.md`; `scripts/screenshots.mjs` con axe y el job de capturas | Ningún hex antiguo (`#00463C`, `#E6F5C8`, `#FF6F59`) en el código, comprobado por `lint:tokens`; contraste AA en los dos temas; favicon de 16 y 32 px desde los PNG; los PNG del logo idénticos byte a byte a los del export (test por hash); capturas de antes y después |
| **2. DS: componentes** | La biblioteca de §1.6 con sus estados (hover, foco, deshabilitado, error), `loading.tsx` y `error.tsx` en todas las secciones | Una página interna de muestra (`/consola/_ds`, solo en local) con cada componente; axe sin infracciones serias; teclado en `Modal`, `Drawer`, `Tabs` y `Steps`; comparación con `bundle.css` en el PR |
| **3. DS: pantallas** | Consola, portal y web con los componentes nuevos y la paridad de §1.7 | Comparación pantalla a pantalla con la maqueta; 390 px sin desbordamiento; ningún color ni fuente sueltos en las pantallas |
| **4. Modelo de configuración** | Esquemas zod, colecciones, ciclo de vida (borrador, validar, publicar, rollback), auditoría `config_changes`, Terraform de la tabla | Tests unitarios del modelo; tests con emulador de publicar y rollback, concurrencia (`rev`) y que lo no publicado no corre; permisos |
| **5. Catálogo y sistemas** | Interfaz de plugin, `odoo19`, `avocat`, `norte`, `generic_webhook` (con servidor falso), `sur`, `wm_suite` y `manglai` como solo provisión, credenciales `sys-*`, "Probar conexión", rotación generalizada | Tests de cada tipo contra sus falsos; un tipo de solo provisión no se puede usar como destino (rechazo en la validación y en el servidor); ninguna credencial en logs ni respuestas; SSRF y lista de dominios probadas |
| **6. Runtime** | `ConfigStore` compartida en los tres servicios, con invalidación; versión en el sobre; `data.delivery` y su DLQ; disyuntor; idempotencia por destino; `poll-sources`. Todo detrás del interruptor | Prueba de aislamiento: un destino caído no retrasa al otro; DLQ con `target_id`; anti-eco intacto; `tenant_id` comprobado en cada salto; un evento en vuelo termina con su versión aunque se publique otra |
| **7. Migración y paridad** | Semilla, plantilla en el alta, interruptor por cliente | Prueba de regresión idéntica en B, C y E; semilla idempotente (ejecutarla dos veces no cambia nada) |
| **8. Consola: sistemas y conexiones** | Listas, formularios, estado por destino, activar o desactivar | Tests de permisos por rol; capturas |
| **9. Consola: editor** | Pasos, mapping con vista previa enmascarada e IA, filtros, validar, simulación, publicar, versiones y rollback | Test de integración de extremo a extremo: crear, validar, simular sin enviar, publicar, entregar, rollback |
| **10. Historial y documentación** | Historial por conexión desde BigQuery, vista de auditoría, `CLAUDE.md`, `REPORT.md` | Docs al día; capturas finales |

**Orden:**
- Design system: 1 → 2 → 3.
- Conexiones: 4 → 5 → 6 → 7.
- Las dos ramas avanzan en paralelo y confluyen en 8 → 9 → 10, que ya usan los componentes nuevos.
- El cambio de clientes a `conexiones` en prd lo hace MFW tras desplegar el PR 7.

---

## Parte 4. Decisiones y preguntas

### Decidido

| # | Decisión |
| --- | --- |
| D1 | La definición pasa a v1.3 con los ADRs 0021–0024 |
| D2 | Sur, WM Suite y Manglai no son destinos de datos en la v1: solo provisión, con su estado visible en la interfaz. No hay destino de tareas manuales. Si exponen un endpoint, entran por el webhook firmado |
| D3 | Un único modelo de configuración, leído por `orchestrator`, `erp-connector` y `pipeline` con una librería compartida y con la versión fijada por evento |
| D4 | Design system: el export de Claude Design es la fuente; logos PNG sin modificar; fuentes servidas desde la app; Cinzel solo en el wordmark; claro fijo con el oscuro ya generado |

| D5 | Modelo de colas: una cola de entrega y una DLQ compartidas, etiquetadas por destino, con disyuntor, orden por (destino, clave), métricas y alertas por destino y reenvío filtrable (§2.5) |
| D6 | El repositorio pasa a privado. El export de Claude Design no se sube hasta que lo confirmes. Las capturas, solo como artefacto de CI con retención de 7 días y datos falsos de la semilla |
| D7 | Sin SVG del logo: PNG a la mitad de su tamaño como máximo; `TODO` del SVG maestro en la definición |
| D8 | Los iconos del export sustituyen a `lucide-react`. Un icono que falte se lista en el PR; no se mezcla con lucide |
| D9 | Cinzel solo en el wordmark, recogido en el ADR 0022 |

### Valores por defecto aplicados

Las marcas señalan lo que es difícil de deshacer (**irreversible**) o afecta a la seguridad (**seguridad**).

| # | Pregunta | Valor por defecto | Marca |
| --- | --- | --- | --- |
| 1 | Plano de control | Las altas, bajas y provisión desde Odoo MFW (flujos A y D) quedan fijas en código. Solo el plano de datos es configurable | — |
| 2 | Modelo de colas | Respondida (D5) | — |
| 3 | Sistemas de producto | Un único sistema por producto de MFW, compartido por todos los clientes. La cuenta de cada cliente la crea la provisión, y el `tenant_id` del evento selecciona la cuenta al entregar | **Seguridad:** la separación entre clientes depende de que el adaptador use siempre el `tenant_id` del evento. Se prueba en el PR 5. **Irreversible a medias:** pasar después a un sistema por cliente exige migrar las conexiones |
| 4 | Destino genérico | Solo `mfw_admin` lo crea, y su URL debe estar en una lista de dominios permitidos que gestiona `mfw_admin` desde Configuración, vacía por defecto | **Seguridad:** es la única vía por la que los datos pueden salir a un sistema que no es de MFW |
| 8 | Pantallas fuera de alcance | Conciliación, Uso y facturación y el asistente de alta no aparecen | — |
| 9 | Filtros y sondeo | Filtros de campo, operador y valor, todos con Y. Sondeo cada 5 minutos como mínimo | — |
| 10 | Ida y vuelta del mapping | "Desde el canónico" = devoluciones escritas solo en campos `x_brujula_*` del origen | **Seguridad:** se mantiene la regla de no escribir en Odoo fuera de `x_brujula_*` |
| 11 | Portal | El cliente registra su Odoo desde el portal (crea o actualiza su sistema de origen) y no ve conexiones | — |

**Irreversibles en el despliegue, no en el diseño:**
- el topic `data.delivery` y su DLQ;
- la tabla de auditoría `config_changes`, de solo inserción;
- las columnas nuevas del lineage: BigQuery no permite quitarlas.

Los tres los aplica quien despliegue, con el plan revisado.
