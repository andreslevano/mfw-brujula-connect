# Diseño: design system en toda la consola y conexiones configurables

**Estado:** propuesta, pendiente de aprobación. No hay código todavía.
**Fecha:** 15 dic 2026 · **Rama:** `feature/diseno-ds-y-conexiones` → `dev`
**Alcance:** dos requisitos nuevos sobre la v1 en producción. Brújula está en prd: todo va por ramas y PR a `dev`, nada se despliega desde una sesión de desarrollo.

El requisito 2 choca con la sección 16 de la definición, que deja fuera de la v1 el editor de modelo y contratos, Sur y WM Suite como destinos de datos y otros ERPs. Si se aprueba, la definición pasa a v1.3 y cada decisión de abajo lleva su ADR (pregunta 1).

---

## Parte 1. Design system en toda la consola

### 1.1 Punto de partida

| Pieza | Estado hoy |
| --- | --- |
| `design-system/v1/` | Existe, pero **sin export de Claude Design**: solo `tokens.json` provisional (`TODO(ds-v1)`) y `README-INSTALL.md` |
| Colores | Ya son los del brief: primario `#00463C`, acento claro `#E6F5C8`, alerta `#FF6F59` |
| Tipografía | Ya es la del brief: Inter Tight en títulos, Inter en texto |
| Logo | **No hay.** `Logo.tsx` e `icon.svg` son un símbolo provisional |
| Tokens → código | `npm run tokens` genera `tailwind.config.ts`, `globals.css` y `tokens.ts`; `lint:tokens` prohíbe hex, `rgb()` y paletas de Tailwind en componentes, y un test comprueba el contraste AA |
| Componentes | `ui/index.tsx` (botones, campos, tarjetas, tablas, `Pill`, `Empty`, `Facts`…), `action-form` (con diálogo de confirmación), `drawer`, `status` |
| Estados | Vacío: sí. Error: solo `error.tsx` global. Carga: **no hay** ningún `loading.tsx` |
| Tema | Claro y oscuro, con selector |

Así que el trabajo no es cambiar la paleta: es **alinear pantallas con la maqueta, completar la biblioteca de componentes y estados, y quitar el tema oscuro**.

**Logo:** colocar `design-system/v1/logo.svg` (sobre fondo claro), `logo-negativo.svg` (sobre el verde `#00463C`) y `favicon.svg`. `Logo.tsx` y `app/icon.svg` se generarán desde ahí.

### 1.2 Diferencias con la maqueta

| Tema | Maqueta | Consola hoy | Propuesta |
| --- | --- | --- | --- |
| Grupos del menú | Operación · Modelo de datos · Control | Operación · Datos · Control | Igual que la maqueta |
| Alta de cliente | Asistente en la consola | El alta nace en Odoo MFW; en local, "Alta simulada" | Pregunta 9 |
| Conciliación | Pantalla propia | No existe (fuera de alcance, §16) | Pregunta 9 |
| Uso y facturación | Pantalla propia | No existe (fuera de alcance, §16) | Pregunta 9 |
| Portal | Menú "Mi conexión" | "Conexión y datos" | Igual que la maqueta |
| Textos de cabecera | Introducción de cada pantalla | Parecidos, no idénticos | Copiar los de la maqueta salvo que contradigan la v1 |
| Conexiones (nuevo) | No existe | No existe | Entrada nueva en "Modelo de datos" (Parte 2) |

### 1.3 Biblioteca de componentes

Todo en `apps/console/src/components/ui`, solo con clases de rol:

- **Ya existen y se revisan:** `Button` (primario, secundario, peligro), `Field`/`Input`, `Card`, `Table`, `Pill` (estado siempre con texto), `Empty`, `Drawer`, `Kpis`, `Facts`.
- **Nuevos:**
  - `Modal`: sale de `action-form`, con foco atrapado, cierre con Esc y retorno del foco.
  - `Tabs`: hoy las pestañas de la ficha de cliente están escritas a mano.
  - `Stepper`: para el editor de conexiones.
  - `Select`, `Checkbox`/`Switch`, `Textarea`.
  - `InlineAlert`: información, aviso y error.
  - `Skeleton` y `loading.tsx` por sección.
  - `ErrorState`: `error.tsx` por sección, con reintento.
  - `CodeBlock`: payload enmascarado en la simulación.
  - `DiffView`: cambios entre versiones.
  - `Toast`: resultado de una acción.
- **Navegación:** `Nav` y `Shell` sin cambios de estructura, con los textos de la maqueta.

### 1.4 Accesibilidad y tema

- AA comprobado por test con los pares texto/fondo de los tokens, que ya existe. Se añade una comprobación con axe-core en las capturas de Playwright.
- Foco visible en todo, navegación entera por teclado y nada por debajo de 13 px.
- **Solo tema claro:** se quitan el selector y `color.dark`, y se actualiza la regla de `CLAUDE.md`. Ver pregunta 8.

### 1.5 Revisión visual

- `scripts/screenshots.mjs` (Playwright) recorre todas las pantallas de la consola y del portal contra el entorno local con la semilla: 1.280 px y 390 px, con y sin datos, más los estados de carga, error y vacío forzados.
- Un job de CI en cada PR guarda las capturas de **antes** (`dev`) y **después** (rama) como artefacto, y comenta en el PR una tabla con el resultado de axe y el desbordamiento horizontal. Pregunta 11.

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
- El plano de control: altas, bajas y provisión de cuentas desde Odoo MFW (flujos A y D). Pregunta 3.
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
| `sur`, `wm_suite`, `manglai` | Destinos | **No tienen API de datos.** Pregunta 2 |
| `generic_webhook` | Destino | `POST` JSON por lotes a una URL HTTPS, firmado con HMAC (cabeceras, ventana de 5 min y nonce, como la entrada). Sale por la IP fija del NAT, con la protección SSRF de `safe-fetch` y una lista de dominios permitidos (pregunta 7) |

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
- Los productos MFW son **sistemas de MFW compartidos**: hay un único "Avocat", y cada cliente tiene su cuenta en él gracias a la provisión. Pregunta 6.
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

**Quién lee la configuración.** Hoy el plano de datos no lo lleva el orquestador: el `erp-connector` lee el origen y el `pipeline` canoniza y entrega. Propuesta (pregunta 4):

- `ConfigStore` en `packages/shared`, con la versión publicada por cliente.
- La caché vive en memoria, con un listener de Firestore sobre `config_epoch/{tenant}`, más un TTL de 60 s por si se pierde el listener.
- La usan:
  - `erp-connector`: qué objetos leer y qué disparador usar;
  - `pipeline`: mapping, filtros, contratos, destinos y devoluciones;
  - `orchestrator`: un job nuevo `/jobs/poll-sources`, cada minuto, que decide qué conexiones toca sondear y pide la lectura.

**Versión fijada por evento.** El sobre lleva `connection_id` y `config_version` desde que entra el evento. Un mensaje que se reintenta más tarde se procesa con la versión con la que entró, no con una a medio publicar. Se añaden dos campos opcionales al sobre 6.1.

**Reparto independiente.** Hoy el `pipeline` entrega a todos los productos dentro del mismo mensaje y, si uno falla, relanza el error y Pub/Sub repite el mensaje entero. Propuesta (pregunta 5):

1. El `pipeline` canoniza y pasa QAQC una vez.
2. Por cada destino activo, aplica filtros y contrato y publica un mensaje en el topic nuevo **`data.delivery`**:
   - atributos `tenant_id`, `connection_id`, `target_id` y `config_version`;
   - clave de orden `{target_id}:{objeto}:{clave}`.
3. La suscripción `data.delivery-pipeline` entrega a ese destino. Si falla, solo se repite ese mensaje, y su clave de orden solo bloquea ese destino y ese documento.
4. **Disyuntor por destino.** Tras 5 fallos seguidos se abre durante 5 minutos. Mientras está abierto, los mensajes de ese destino van a **aparcados** (el mecanismo de 24 h de hoy) en lugar de reintentarse en bucle. El job de aparcados los recupera.
5. Al décimo intento, `data.delivery-dlq`, con el `target_id` en los atributos. La consola filtra la cola de mensajes fallidos por destino.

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
| Un destino caído satura reintentos | Disyuntor por destino y aparcado |
| Coste y complejidad de los listeners | Un listener por instancia y cliente activo, con TTL de respaldo |
| Alcance: varias semanas de trabajo y cambio de la definición | PRs pequeños; el design system va en paralelo; la definición pasa a v1.3 con ADRs |
| Más pantallas de administración sobre Next 14, que tiene avisos sin parche (ADR 0020) | Recomendación: actualizar Next antes del PR 7 |

---

## Parte 3. Plan por PRs

Cada PR sale de `dev`, pasa `npm run verify` y se revisa antes de fusionarse. No se despliega nada desde aquí.

| PR | Contenido | Hecho cuando |
| --- | --- | --- |
| **0** | Este documento | Aprobado; definición v1.3 y ADRs redactados |
| **1. DS: base** | Componentes nuevos (§1.3), `loading.tsx` y `error.tsx` por sección, solo tema claro, sitio para el logo, `scripts/screenshots.mjs` y el job de capturas | `lint:tokens` y el test de contraste en verde; axe sin errores serios; capturas de antes y después en el PR |
| **2. DS: pantallas** | Todas las pantallas alineadas con la maqueta: menú, textos, estados | Comparación pantalla a pantalla en el PR; 390 px sin desbordamiento; teclado en todas |
| **3. Modelo de configuración** | Esquemas zod, colecciones, servicio de ciclo de vida (borrador, validar, publicar, rollback), auditoría `config_changes`, Terraform de la tabla | Tests unitarios del modelo; tests con emulador de publicar y rollback, concurrencia (`rev`) y que lo no publicado no corre; permisos |
| **4. Catálogo y sistemas** | Interfaz de plugin, `odoo19`, `avocat`, `norte`, `generic_webhook` (con servidor falso), credenciales `sys-*`, "Probar conexión", rotación generalizada | Tests de cada tipo contra sus falsos; ninguna credencial en logs ni respuestas; SSRF y lista de dominios probadas |
| **5. Runtime** | `ConfigStore` con invalidación, versión en el sobre, `data.delivery` y su DLQ, disyuntor, idempotencia por destino, `poll-sources`; todo detrás del interruptor | Prueba de aislamiento: un destino caído no retrasa al otro; DLQ con `target_id`; anti-eco intacto; `tenant_id` comprobado en cada salto |
| **6. Migración y paridad** | Semilla, plantilla en el alta, interruptor por cliente | Prueba de regresión idéntica en B, C y E; semilla idempotente (ejecutarla dos veces no cambia nada) |
| **7. Consola: sistemas y conexiones** | Listas, formularios, estado por destino, activar o desactivar | Tests de permisos por rol; capturas |
| **8. Consola: editor** | Pasos, mapping con vista previa enmascarada e IA, filtros, validar, simulación, publicar, versiones y rollback | Test de integración de extremo a extremo: crear, validar, simular sin enviar, publicar, entregar, rollback |
| **9. Historial y documentación** | Historial por conexión desde BigQuery, vista de auditoría, definición v1.3, ADRs, `CLAUDE.md`, `REPORT.md` | Docs al día; capturas finales |

El orden es 3 → 4 → 5 → 6 → 7 → 8 → 9. Los PR 1 y 2 van en paralelo. El cambio de clientes a `conexiones` en prd lo hace MFW tras desplegar el PR 6.

---

## Parte 4. Preguntas

1. **Alcance.** Esto contradice la §16 (editor de contratos, Sur y WM Suite como destinos, otros ERPs). ¿Actualizo la definición a v1.3 con estos cambios y los ADRs correspondientes?
2. **Sur, WM Suite y Manglai como destinos de datos.** No tienen API de datos ni adaptador; hoy solo se provisionan con tareas manuales. ¿Hay API o contrato? Si no, propongo dos opciones: un destino "manual" que crea tareas, o usar `generic_webhook` si exponen un endpoint.
3. **Plano de control.** Las altas, bajas y provisión desde Odoo MFW (flujos A y D), ¿se quedan fijas? Propongo que sí: el requisito habla de flujos de datos.
4. **Dónde vive la configuración.** El requisito dice que la lee el orquestador, pero hoy el plano de datos está en `erp-connector` y `pipeline`. Propongo que los tres lean la misma `ConfigStore`. ¿De acuerdo?
5. **Cola de fallidos por destino.** Propongo un topic de entrega y una cola de fallidos (DLQ) compartida, con `target_id` en cada mensaje y un disyuntor por destino, en lugar de crear suscripciones por destino en ejecución. ¿Vale?
6. **Sistemas de producto.** ¿Un único sistema "Avocat" de MFW para todos los clientes, con la cuenta de cada uno creada por la provisión? ¿O un sistema por cliente?
7. **Destino genérico.** ¿Solo `mfw_admin` puede crearlo? ¿Y limito sus URL a una lista de dominios permitidos que gestiona MFW? Recomiendo las dos cosas.
8. **Solo tema claro.** ¿Quito el selector y el tema oscuro de la consola y también de la web comercial?
9. **Pantallas de la maqueta fuera de alcance.** "Conciliación", "Uso y facturación" y el asistente "Alta de cliente": ¿las omito (recomendado), o las dejo visibles como "próximamente"?
10. **Logo.** ¿Me pasas `logo.svg`, `logo-negativo.svg` y `favicon.svg` para `design-system/v1/`? Hasta entonces se queda el símbolo provisional.
11. **Capturas en el PR.** El repositorio es público. ¿Vale un artefacto de CI enlazado desde un comentario (solo datos de la semilla, todos falsos)? ¿O prefieres hacer el repositorio privado antes?
12. **Filtros y sondeo.** ¿Bastan filtros simples (campo, operador, valor, todos con Y)? ¿Y un sondeo mínimo cada 5 minutos?
13. **Ida y vuelta del mapping.** "Desde el modelo canónico" lo entiendo como las devoluciones que se escriben en `x_brujula_*` del origen (como la huella de Norte). ¿Es eso, o esperas destinos que escriban otros campos del ERP?
14. **Portal.** El cliente sigue registrando su Odoo desde el portal, lo que crea o actualiza su sistema de origen, pero no ve conexiones. ¿Correcto?
