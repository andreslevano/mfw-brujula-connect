# Brújula Connect — Documento de definición v1.4

Versión 1.4 · 16 dic 2026 · Aprobada el 16 dic 2026, con los valores por defecto de C1–C22. Sustituye a la v1.3 del 15 dic 2026.
- **Qué cambia:** Brújula pasa a ser una plataforma multicliente de MAD Cloud, con MobilityForWork como primer cliente (ADRs 0026 a 0032). Cambian los roles, la identidad y el catálogo de sistemas.
- **Detalle:** `docs/diseno/PLATAFORMA-MULTICLIENTE.md`, que empieza por la lista de puntos que chocan con la v1.3 (C1–C22).

**Dueño de la plataforma:** MAD Cloud. Primer cliente: MobilityForWork (MFW), con sus clientes finales. `TODO(brujula)`: acuerdo escrito MAD Cloud–MFW sobre propiedad y tratamiento (C1).
**Alojamiento:** proyecto `brujula-mfw` (número 487039406581) en la cuenta de Firebase/GCP de MAD Cloud.

Este documento es la fuente de verdad para construir la v1. Si el código y este documento discrepan, manda este documento; si este documento no cubre algo, se aplica el supuesto de la sección 17 y se deja `TODO(brujula)`.

---

## 1. Qué es y qué no es

**Brújula Connect** es una plataforma de integración de MAD Cloud para varios **clientes** (empresas). Cada cliente conecta sus sistemas de origen con N destinos mediante conexiones configurables (4.F). Dentro de un cliente puede haber **clientes finales**: es el caso de MFW, cuyos clientes son cada uno un cliente final (`tenant_id`).

Para su primer cliente, MobilityForWork, conecta

- **Odoo MFW** (quién es cliente y qué soluciones tiene contratadas), y
- **el ERP de cada cliente** (sus datos de negocio, por defecto su propio Odoo 19),

con las soluciones del portafolio MFW: **Avocat, Norte, Sur, WM Suite y Manglai**.

Hace dos cosas, en dos planos separados:

| Plano | Qué mueve | Origen → destino |
| --- | --- | --- |
| Control | Clientes, soluciones contratadas, usuarios, accesos, bajas | Odoo MFW → productos e IdP |
| Datos | Maestro (materiales, proveedores, BOM, almacenes, UdM) y transaccional (pedidos, entregas, movimientos, facturas), más los resultados que devuelven los productos | ERP del cliente ↔ productos |

**No es:**

- Un ERP ni un MDM: no es dueño de ningún dato de negocio; solo los traduce, valida, enruta y traza.
- Una herramienta de permisos por usuario: el acceso se define **por cliente**.

**Conduit AI** es el concepto de referencia (registro de esquemas, mapping con IA, QAQC por registro, cuarentena, lineage). No existe código de Conduit: todo se implementa en este repositorio. La propiedad está pendiente del acuerdo MAD Cloud–MFW (C1).

---

## 2. Actores y roles

Detalle en ADR 0027. El rol y el cliente salen siempre del token; el servidor los comprueba en cada petición.

| Actor | Dónde actúa | Rol | Puede |
| --- | --- | --- | --- |
| Dueño de la plataforma (MAD Cloud) | `/plataforma` | `platform_owner` | Ciclo de vida del cliente: alta, suspensión, dominios, lista de webhooks y primer admin. Ver de todos los clientes la configuración, el estado, los errores, los metadatos de cuarentena y la auditoría. Nunca credenciales, payloads ni datos sin enmascarar; cada vista queda auditada (ADR 0031). TOTP obligatorio |
| Soporte de la plataforma | `/plataforma` | `platform_support` | Lo mismo en solo lectura, sin ciclo del cliente (más adelante) |
| Administrador del cliente | Consola del cliente | `customer_admin` | Sistemas, credenciales, conexiones, publicar y rollback, usuarios de su empresa y entrada por dominio. Ve sus datos sin enmascarar |
| Operador del cliente | Consola del cliente | `customer_operator` | Activar y desactivar destinos, reintentar, reprocesar cuarentena, cerrar tareas y aprobar mappings |
| Lector del cliente | Consola del cliente | `customer_viewer` | Solo lectura enmascarada. Es el rol de quien entra por dominio (ADR 0029) |
| Administrador del cliente final | Portal | `end_client_admin` | Ver su conexión, calidad y lo que comparte; registrar, rotar o revocar la credencial de su ERP |
| Usuario del cliente final | Productos (no Brújula) | — | Usa las soluciones contratadas; Brújula solo le da de alta |
| Servicios internos | — | service accounts | Cada servicio con su cuenta y permisos mínimos |

Los roles `mfw_admin`, `mfw_operator` y `mfw_viewer` pasan a ser `customer_admin`, `customer_operator` y `customer_viewer` dentro del cliente MobilityForWork, y `client_admin` pasa a `end_client_admin`.

El contrato (qué soluciones tiene un cliente) **no se edita en Brújula**: se edita en Odoo MFW. La consola lo muestra en solo lectura.

---

## 3. Arquitectura

### 3.1 Componentes

| Componente | Responsabilidad | Implementación |
| --- | --- | --- |
| Ingress | Única entrada pública de eventos. Verifica firma HMAC, timestamp (±5 min) y nonce; rate limit; publica en el bus. Sin lógica de negocio | Cloud Run `ingress` detrás de External HTTPS Load Balancer + Cloud Armor |
| Bus de eventos | Desacopla. Un topic por familia de objeto, ordering key por documento, dead-letter por topic | Pub/Sub |
| Orquestador | Plano de control. Estado por cliente × producto; altas, cambios, bajas; reintentos; revocación | Cloud Run `orchestrator` + Cloud Workflows |
| Provisión | Adaptadores por producto con interfaz común | Paquete `connectors`, usado por `orchestrator` |
| Conector ERP | Lee el detalle tras cada aviso (Odoo JSON-2), carga inicial por lotes, escribe resultados en `x_brujula_*` | Cloud Run `erp-connector` |
| Pipeline | Plano de datos. Canonización, QAQC, cuarentena, aparcado por dependencia, filtrado por contrato, entrega a productos, lineage | Cloud Run `pipeline` |
| Mapper IA | Propone mapeos campo a campo; nunca aplica sin aprobación si la confianza es < 90 % | Vertex AI (Gemini), invocado por `pipeline` |
| Tokens y secretos | OAuth2 client credentials hacia productos; credenciales ERP por cliente; rotación | Secret Manager + Cloud KMS + Cloud Scheduler |
| Audit | Lineage inmutable de todas las cajas, sin payload | BigQuery |
| Cuarentena y payloads | Registros fallidos y payloads temporales | Firestore + Cloud Storage (30 días) |
| IdP | Login de la consola y del portal; SSO de usuarios del cliente en fase 2 | Identity Platform (multi-tenant) |
| Consola y portal | Consola de operaciones MFW y portal del cliente | Cloud Run `console` (Next.js) |

### 3.2 Stack

- **Lenguaje:** TypeScript estricto, Node 20.
- **Repositorio:** monorepo con npm workspaces.
- **Servicios:** Fastify sobre Cloud Run, uno por carpeta, con Dockerfile propio.
- **Consola:** Next.js 14 App Router + Tailwind, tokens del design system de Brújula.
- **Validación:** zod en todos los bordes (entrada HTTP, mensajes de Pub/Sub, respuestas de APIs externas).
- **Infraestructura:** Terraform con un único entorno en la nube, `prd` (ver `GCP-SETUP.md`). La estructura de `infra/terraform` permite añadir `dev` más adelante sin reescribir módulos.
- **Firebase:** como en los demás proyectos (`.firebaserc` con alias `prd`, `firebase.json`, `firestore.rules`, `firestore.indexes.json`). Firebase gestiona Firestore, Authentication (Identity Platform), el Hosting de la consola (reescritura al Cloud Run `console` en `europe-southwest1`) y los emuladores; Terraform gestiona el resto. `firestore.rules` deniega todo acceso desde cliente.
- **Región:** `europe-southwest1` (Madrid). Si un servicio no está disponible allí, `europe-west1` solo para ese servicio, documentado en un ADR.

### 3.3 Estructura del repositorio

```
apps/console/                 Next.js: consola MFW + portal del cliente
services/ingress/             webhooks firmados → Pub/Sub
services/orchestrator/        plano de control + provisión
services/pipeline/            canonización, QAQC, enrutado, entrega, lineage
services/erp-connector/       Odoo JSON-2: lectura, carga inicial, escritura de retorno
packages/shared/              sobre de evento, HMAC, logger con enmascarado, tokens OAuth2, errores
packages/canonical-model/     modelo canónico v0 (zod + JSON Schema), clasificación de campos, contratos de datos
packages/connectors/          OdooClient, ProvisioningAdapter (Avocat, Norte, Manglai manual), DeliveryAdapter
workflows/                    alta-cliente.yaml, baja-cliente.yaml
integrations/odoo/brujula_connector/   módulo Odoo 19 (Python): campos x_brujula_* y aviso firmado
infra/terraform/              envs/prd, modules/*
design-system/v1/             export de Claude Design (tokens.json, README, logo)
docs/                         definicion/, adr/, PROGRESS.md, REPORT.md
dev/                          emuladores y servidores falsos (Odoo, Avocat, Norte)
```

---

## 4. Flujos

### A. Alta de cliente (plano de control)

1. MFW crea o edita el cliente en Odoo MFW y marca sus soluciones contratadas.
2. Odoo MFW envía un aviso mínimo firmado a `POST /hooks/odoo-mfw`.
3. Ingress verifica y publica en `control.cliente`.
4. El orquestador lee el cliente completo de Odoo MFW por JSON-2, crea el tenant si no existe y calcula la diferencia entre contratado y activo.
5. Por cada producto a dar de alta: pide token OAuth2, llama al adaptador (`createTenant`, `createAdminUser`), guarda el estado. Manglai crea una tarea manual.
6. Por cada producto retirado: `revokeAccess`.
7. Cada paso escribe lineage. Si un producto falla, los demás siguen; el fallido pasa a `error` y se reintenta.

### B. Dato maestro o transaccional

1. Cambia un registro en el ERP del cliente; su Odoo envía un aviso mínimo `{objeto, id, write_date}` a `POST /hooks/erp/{tenantId}`.
2. Ingress verifica con el secreto HMAC de ese tenant y publica en `data.erp.changed`.
3. `erp-connector` lee el detalle con la credencial del tenant y publica el registro en `data.{objeto}`.
4. `pipeline` canoniza, valida (QAQC) y decide:
   - **Falla una regla:** cuarentena.
   - **Falta una dependencia en destino** (p. ej. el material de un pedido): aparcado, reintento cada 5 min hasta 24 h; después, alerta.
   - **Correcto:** para cada producto suscrito y contratado, filtra campos según el contrato de datos y entrega con token e `Idempotency-Key`.
5. Lineage por registro y destino.

### C. Retorno de resultados

1. Un producto publica un resultado (huella de Norte, estado EUDR de Sur, confirmación de WM Suite) en `POST /hooks/product/{product}`, firmado.
2. Mismo recorrido: ingress → `data.resultado` → pipeline (canoniza y valida).
3. `erp-connector` escribe en el ERP del cliente solo en campos `x_brujula_*`.
4. El evento de cambio que genera esa escritura en el ERP se reconoce por `origin = brujula` y versión, y se descarta (anti-eco).

### D. Baja de cliente

1. En Odoo MFW el cliente deja de estar activo o se le quitan todas las soluciones.
2. El orquestador ejecuta `baja-cliente`: revocar acceso en cada producto, revocar sesiones y refresh tokens en el IdP, desactivar la credencial ERP del tenant, registrar en audit.
3. Objetivo: acceso cortado en menos de 15 minutos. Los datos se conservan 30 días para auditoría y luego se borran.

### E. Carga inicial de un cliente

1. El administrador del cliente registra en el portal la URL de su Odoo, el usuario de servicio y la API key.
2. `erp-connector` prueba la conexión y los permisos, y guarda la clave en Secret Manager (`erp-{tenantId}-api-key`).
3. Lee los maestros contratados en lotes de 200 (paginado por `id`), los publica y guarda un cursor reanudable.
4. Al terminar, genera un informe de calidad (válidos, en cuarentena, causas principales) visible en consola y portal.
5. El tenant pasa a modo deltas.

### F. Conexiones configurables (plano de datos)

Las rutas de datos de B, C y E dejan de estar fijas en código: son **conexiones** que cada cliente gestiona en su consola, sin redesplegar. Diseño completo en `docs/diseno/DS-Y-CONEXIONES.md`, revisado para varios clientes por `docs/diseno/PLATAFORMA-MULTICLIENTE.md`.

1. **Sistema:** un punto de conexión registrado: tipo, URL, método de autenticación y dueño (un cliente y, si es de un cliente final, también ese cliente final). Las credenciales van solo a Secret Manager (`sys-{systemId}-…`), se escriben y nunca se vuelven a mostrar, con la caducidad y rotación de la sección 11.
2. **Catálogo** (ADR 0030): un plugin versionado por tipo en el código y su ficha en Firestore, con estado.
   - **LIVE**, el único que se publica: Odoo 19, Avocat, Norte y el webhook genérico firmado.
   - **WAITING_API:** Sur, Manglai y WM Suite (solo provisión, ADR 0024).
   - **PLANNED:** Odoo 16–18, los ERP y destinos de mercado y REST / CSV-SFTP genérico.
   - Los productos de MFW solo están disponibles para el cliente MobilityForWork.
3. **Conexión:** un origen y N destinos por cliente. Define los objetos, el disparador (aviso o sondeo cada 5 minutos como mínimo) y, por destino: objetos, filtros, mapping, contrato y devoluciones a campos `x_brujula_*`.
4. **Ciclo de vida:** borrador → validada → publicada, con versiones y rollback a la anterior. Solo corre lo publicado.
5. **Ejecución:**
   - `orchestrator`, `erp-connector` y `pipeline` leen la misma configuración publicada, con caché e invalidación al publicar.
   - Cada evento fija la versión con la que entra.
   - La entrega se reparte por destino en `data.delivery` (ADR 0023): un destino que falla no frena a los demás.
6. **El plano de control (A y D) sigue fijo en código.**
7. Los flujos actuales se migran a conexiones publicadas con el mismo comportamiento, comprobado con una prueba de regresión, y se activan cliente a cliente.

---

## 5. Acceso a soluciones y estados

### 5.1 Configuración del acceso (por cliente)

- En Odoo MFW, en `res.partner`: campo booleano `x_brujula_cliente` y campo many2many `x_brujula_soluciones` (valores: `avocat`, `norte`, `sur`, `wm_suite`, `manglai`). Alternativa a confirmar: líneas de `sale.subscription` confirmada.
- Todos los usuarios de un cliente acceden a todas sus soluciones contratadas.

### 5.2 Estado de provisión por cliente × producto

```
pendiente → en_curso → activo
                    ↘ error → reintentando → activo
                                          ↘ fallido (tras 24 h, requiere acción)
activo → revocando → revocado
manual (Manglai): pendiente_manual → activo (cuando el operador cierra la tarea)
```

### 5.3 Estado del cliente (agregado)

`carga_inicial` · `activo` · `provision_parcial` (algún producto en error) · `baja_en_curso` · `baja_completada`.

---

## 6. Modelo de eventos

### 6.1 Sobre común (todos los mensajes del bus)

```json
{
  "event_id": "evt_01JF3Z8Q9K2M4N6P8R0S",
  "event_type": "data.material.changed",
  "customer_id": "cus_mobilityforwork",
  "tenant_id": "tn_agricola-los-andes",
  "object": "material",
  "object_key": "MAT-UVA-0007",
  "version": 42,
  "origin": "erp",
  "occurred_at": "2026-12-13T10:24:08Z",
  "received_at": "2026-12-13T10:24:09Z",
  "trace_id": "4bf92f3577b34da6a3ce929d0e0e4736",
  "payload_ref": "gs://brujula-mfw-payloads/tn_agricola-los-andes/evt_01JF3Z8Q9K2M4N6P8R0S.json",
  "payload": { }
}
```

- `origin`: `odoo_mfw` | `erp` | `product:<nombre>` | `brujula`.
- `payload` va en línea si ocupa menos de 64 KB; si no, en `payload_ref`.
- `customer_id` y `tenant_id` los pone ingress a partir del sistema o del cliente final registrado, nunca del cuerpo. La pareja se comprueba en cada salto (ADR 0026).
- **Idempotencia:** `event_id` es único; cada consumidor guarda los procesados durante 7 días y descarta duplicados.

### 6.2 Topics (cada uno con su `-dlq`)

| Topic | Productor | Consumidor | Ordering key |
| --- | --- | --- | --- |
| `control.cliente` | ingress | orchestrator | `tenant_id` |
| `data.erp.changed` | ingress | erp-connector | `tenant_id:object:object_key` |
| `data.material`, `data.proveedor`, `data.bom`, `data.almacen` | erp-connector | pipeline | `tenant_id:object_key` |
| `data.pedido` (fase 2) | erp-connector | pipeline | `tenant_id:object_key` |
| `data.resultado` | ingress | pipeline | `tenant_id:object:object_key` |
| `data.writeback` | pipeline | erp-connector | `tenant_id:object_key` |
| `data.delivery` | pipeline | pipeline (entrega a un destino) | `target_id:object:object_key`; atributos `tenant_id`, `connection_id`, `target_id`, `config_version` |

Suscripciones push autenticadas con OIDC hacia Cloud Run; `maxDeliveryAttempts` = 10 antes de la DLQ.

---

## 7. APIs

### 7.1 Webhooks de entrada (servicio `ingress`)

| Método y ruta | Quién llama | Secreto HMAC |
| --- | --- | --- |
| `POST /hooks/odoo-mfw` | Odoo MFW | `odoo-mfw-webhook-hmac` |
| `POST /hooks/erp/{tenantId}` | Odoo del cliente | `erp-{tenantId}-webhook-hmac` |
| `POST /hooks/product/{product}` | Norte, Sur, WM Suite | `product-{product}-webhook-hmac` |
| `GET /healthz` | Load balancer | — |

Cabeceras obligatorias: `X-Brujula-Timestamp` (epoch en segundos), `X-Brujula-Nonce` (UUID), `X-Brujula-Signature` = `hex(HMAC-SHA256(secret, timestamp + "." + nonce + "." + rawBody))`.

Respuestas: `202` aceptado; `400` cuerpo inválido; `401` firma inválida; `409` nonce repetido; `422` timestamp fuera de ventana; `429` rate limit. Cuerpo máximo: 64 KB, porque el aviso es mínimo.

Aviso mínimo esperado:

```json
{ "model": "product.product", "id": 4812, "write_date": "2026-12-13 10:24:08", "action": "write" }
```

> Odoo no firma los webhooks por defecto. Hace falta un pequeño módulo `brujula_connector` para Odoo (instalable en Odoo MFW y en el del cliente) que envíe el aviso firmado y cree los campos `x_brujula_*`. Va en `integrations/odoo/brujula_connector/`.

### 7.2 Contrato que deben exponer los productos (Avocat y Norte en el MVP)

| Operación | Llamada | Idempotente por |
| --- | --- | --- |
| Token | `POST /oauth/token` (client credentials, scopes) | — |
| Crear tenant | `POST /brujula/v1/tenants` `{tenant_id, name, tax_id, country}` | `tenant_id` |
| Crear admin | `POST /brujula/v1/tenants/{id}/users` `{email, role:"admin"}`, con invitación de un solo uso | `email` |
| Revocar acceso | `POST /brujula/v1/tenants/{id}/revoke` | `tenant_id` |
| Entregar datos | `PUT /brujula/v1/tenants/{id}/{object}:batch` (hasta 50 registros) | `Idempotency-Key` + clave natural + versión |
| Consultar existencia | `GET /brujula/v1/tenants/{id}/{object}/{key}` | — |

Si un producto aún no expone este contrato, el adaptador lo traduce a su API actual y se marca `TODO(brujula)` con lo que falta. En el entorno local los dos productos se simulan con servidores falsos que cumplen exactamente este contrato.

### 7.3 Odoo (JSON-2)

`POST {odoo_url}/json/2/{model}/{method}` con `Authorization: bearer {api_key}`. Métodos usados: `search_read` (lectura y carga inicial paginada), `read` (detalle tras aviso), `write` (solo campos `x_brujula_*`).

---

## 8. Datos

### 8.1 Firestore

```
customers/{customerId}
  name, slug, status (activo|suspendido), idp_tenant_id, auto_join, invite_scope, webhook_domains[], created_at
customers/{customerId}/domains/{domain}       status, txt_value, verified_at, last_check_at
customers/{customerId}/members/{uid}          role, via (invitacion|dominio|bootstrap), joined_at, last_seen_at
customers/{customerId}/invitations/{sha256}   email, role, expires_at, used_at, revoked_at (ADR 0025)
identities/{sha256(email)}                    level, customer_id (un email, una identidad)
catalog/{type}                                name, category, roles, status, plugin_version, objects, available_to
tenants/{tenantId}
  customer_id, name, tax_id, country, odoo_mfw_partner_id, status, contracted: string[], created_at, updated_at
tenants/{tenantId}/provisioning/{product}
  state, product_tenant_id, attempts, last_error, next_retry_at, updated_at
tenants/{tenantId}/erp_connection/current
  odoo_url, service_user, secret_ref, key_expires_at, last_test_at, status
tenants/{tenantId}/initial_load/{runId}
  cursor_by_object, counts {read, valid, quarantined}, status, report
quarantine/{id}
  tenant_id, object, object_key, rule_id, message, payload_ref, ai_suggestion {text, confidence}, cause_group, status, created_at
parked/{id}
  tenant_id, document_key, waits_for {object, key, product}, next_retry_at, expires_at
mappings/{tenantId}_{object}_{product}
  version, fields: [{source, canonical, target, confidence, status}]
tasks/{id}
  tenant_id, product, title, detail, status, created_at, done_by, done_at
processed_events/{eventId}      (TTL 7 días)
```

Reglas:
- ningún secreto en Firestore, solo `secret_ref`;
- Firestore solo accesible desde los servicios, nunca desde el navegador;
- todo documento de datos lleva `customer_id`, que se comprueba al leerlo.

### 8.2 BigQuery `audit.lineage` (particionada por día, retención 5 años)

`ts, trace_id, event_id, customer_id, tenant_id, component, action, object, object_key, source_field, target_system, target_field, result, http_status, payload_sha256, actor`

No se guarda el payload: solo su hash. Las filas anteriores a la v1.4 tienen `customer_id` vacío, que se lee como MobilityForWork.

### 8.2 bis BigQuery `audit.access_events` y `audit.config_changes`

- **`access_events`** (solo inserción): vistas de la plataforma sobre datos de un cliente, entradas por dominio, invitaciones, cambios de rol, retiradas, dominios, suspensiones y bootstrap.
- **`config_changes`:** cada cambio de configuración, con `customer_id`.

### 8.3 Cloud Storage

`gs://brujula-payloads-{env}/{tenantId}/{eventId}.json`, con borrado a los 30 días.

---

## 9. Modelo canónico v0

| Entidad | Campos clave (resumen) | Clasificación | Origen |
| --- | --- | --- | --- |
| Cliente | id, razon_social, id_fiscal, pais, contacto_email | PII: contacto_email | Odoo MFW |
| Usuario | id, email, nombre, rol | PII: email, nombre | IdP |
| Proveedor | codigo, razon_social, id_fiscal, pais_origen, geolocalizacion | Comercial: todo | ERP |
| Material | codigo, nombre, udm, peso_kg, categoria, envase {material, peso_g, pct_reciclado} | — | ERP |
| BOM | material_padre, componentes [{material, cantidad, udm}] | — | ERP |
| Almacén | codigo, nombre, pais | — | ERP |
| Pedido (fase 2) | numero, tipo, fecha, contraparte, lineas [{material, cantidad, udm, precio}] | Comercial: contraparte, precio | ERP |
| Huella | material, kg_co2e, l_agua, metodologia, calculado_en | — | Norte |

Cada entidad lleva `tenant_id`, `version` y `source_ref`. Las unidades se normalizan a un catálogo cerrado (`KG`, `G`, `L`, `UNIT`, `M`…). Los códigos de país siguen ISO 3166-1 alfa-2.

### 9.1 Contratos de datos (MVP)

| Entidad | Avocat | Norte |
| --- | --- | --- |
| Cliente | razon_social, id_fiscal, pais | razon_social, pais |
| Proveedor | razon_social, id_fiscal, pais_origen | razon_social, pais_origen |
| Material | — | codigo, nombre, udm, peso_kg, categoria, envase |
| BOM | — | todo |
| Huella | — | (devuelve) |

Todo campo no listado se elimina antes de la entrega.

---

## 10. Reglas QAQC v0

| Id | Entidad | Regla | Severidad |
| --- | --- | --- | --- |
| Q01 | Todas | `tenant_id` presente y coincide con la credencial de origen | Bloqueante |
| Q02 | Cliente, Proveedor | `id_fiscal` con formato válido según país (ES NIF/CIF, CL RUT con dígito verificador, PE RUC, CO NIT, MX RFC) | Bloqueante |
| Q03 | Proveedor | `pais_origen` presente si el producto destino es Sur | Bloqueante para Sur |
| Q04 | Material | `udm` existe en el catálogo canónico | Bloqueante |
| Q05 | Material | `peso_kg` ≥ 0 | Bloqueante |
| Q06 | Material | `envase.pct_reciclado` entre 0 y 100 | Bloqueante |
| Q07 | BOM | todos los componentes existen como Material del mismo tenant | Aparca |
| Q08 | Todas | `version` mayor que la última procesada para esa clave | Descarta (evento viejo) |
| Q09 | Todas | Tamaño y tipos según el esquema zod de la entidad | Bloqueante |

Cada fallo bloqueante va a cuarentena con su `rule_id`. La IA puede proponer una corrección, que un operador aplica o rechaza: nada se corrige solo.

---

## 11. Seguridad (no negociable)

1. Ninguna credencial estática de larga vida en el camino crítico. Tokens OAuth2 de 5–15 min con scope mínimo (`provision:write`, `users:write`, `access:revoke`, `data:write`, `data:read`).
2. Secretos solo en Secret Manager; el código y Firestore guardan referencias. Nunca en logs, repo, tests ni variables de entorno en texto plano del CI.
3. Workload Identity entre servicios y para GitHub Actions; prohibidas las claves JSON de service account.
4. `tenant_id` obligatorio y verificado en cada salto; si no coincide con la credencial: rechazo, cuarentena y evento de seguridad.
5. Contrato de datos por producto: se filtra todo campo no autorizado.
6. Campos PII y comerciales clasificados en el modelo canónico; enmascarados en logs y en la consola, salvo para el `customer_admin` sobre los datos de su propio cliente. Ningún rol de plataforma los ve sin enmascarar.
7. Credencial ERP por cliente: usuario de servicio con lectura según contrato y escritura solo en `x_brujula_*`; caducidad de 90 días; rotación automática a los 80; revocable por el cliente.
8. Idempotencia en todo: `event_id` en el bus, `Idempotency-Key` hacia productos.
9. Sin contraseñas en el onboarding: invitación de un solo uso o entrada por dominio verificado por DNS con prueba del buzón (ADR 0029). Ningún rol de plataforma se obtiene por dominio. TOTP obligatorio en los roles de plataforma.
13. Aislamiento entre clientes: un cliente nunca ve datos de otro. `customer_id` sale de la sesión o del registro, nunca de la petición, y se comprueba en cada salto.
10. Al Mapper IA solo se envían nombres de campo y valores de ejemplo enmascarados.
11. Retención: payload 30 días; lineage sin payload 5 años; datos en `europe-southwest1`.
12. Cloud Armor delante del load balancer: reglas OWASP preconfiguradas y rate limit por IP y por ruta.

---

## 12. Requisitos no funcionales

| Tema | Objetivo v1 |
| --- | --- |
| Latencia p95 | Alta de accesos < 5 min; baja < 15 min; maestro < 5 min; resultados < 24 h |
| Volumen año 1 (supuesto) | ~7,3 M entregas/mes; ~3 msg/s de media, ~30 en pico |
| Carga inicial | 50.000 materiales en menos de 10 min por producto con lotes de 50 |
| Disponibilidad | 99,5 % mensual en ingress (supuesto) |
| Pérdida de eventos | Cero: todo evento aceptado (202) termina en entregado, cuarentena, aparcado o DLQ con alerta |
| Observabilidad | Logs estructurados con `trace_id` y `tenant_id`; métricas por topic, DLQ y producto; alertas en DLQ > 0, 5xx > 1 %, secretos a < 10 días de caducar |
| Accesibilidad | WCAG 2.2 AA; usable a 390 px |
| Idioma | Español (es-ES y LATAM); números 1.234,5; fechas "13 dic 2026"; horas en 24 h |

---

## 13. Consola y portal

### 13.1 Pantallas (referencia visual: `maqueta-brujula-connect.html`)

| Pantalla | MVP | Fase 2 |
| --- | --- | --- |
| Plataforma: clientes (alta, suspender, dominios con verificación DNS, lista de webhooks, primer admin) | Sí | — |
| Plataforma: conexiones de todos los clientes con filtros, salud y errores, auditoría de accesos | Sí | — |
| Usuarios del cliente (miembros, invitar, promover, quitar, entrada por dominio) | Sí | — |
| Resumen (KPIs, entregas por hora, atención, rutas cliente → productos) | Sí | — |
| Clientes y ficha (Provisión, Conexión ERP, Datos y calidad, Usuarios, Historial) | Sí | — |
| Flujos de datos con drawer de trazabilidad | Sí | — |
| Cuarentena y aparcados | Sí | Corrección en lote |
| Modelo canónico y aprobación de mappings | Lectura + aprobar/rechazar | Editor |
| Contratos de datos | Lectura (cada conexión define el suyo) | — |
| Sistemas (tarjetas del catálogo con estado, alta, prueba de conexión, sustituir credencial) | Sí | — |
| Conexiones (estado por destino, editor, validar, simular, publicar, rollback, historial) | Sí | — |
| Cola de fallidos (reenvío filtrable por destino) | Sí | — |
| Seguridad (OAuth, credenciales ERP, eventos) | Sí | — |
| Tareas manuales (Manglai) | Sí | — |
| Auditoría | Sí | Exportación |
| Conciliación | — | Sí |
| Uso y facturación | — | Sí |
| Configuración | Lectura + dominios permitidos del webhook genérico | Edición |
| Portal del cliente (conexión ERP, calidad, qué comparte, revocar) | Sí | SSO |
| Alta simulada | Solo en local (`BRUJULA_DEMO=1`) | — |

### 13.2 Design system

- **Fuente de verdad:** el export de Claude Design en `design-system/v1/claude-design/` (ADR 0022). La paleta de partida provisional desaparece.
- **Generación:** `tokens.json` se traduce a las clases de rol de los componentes y genera `tailwind.config`, `globals.css` y `lib/tokens.ts`. Ningún valor se define dos veces.
- **Componentes:** se reescriben en React según `README.md` y `components/bundle.css`; el bundle no se distribuye.
- **Tipografía:** fuentes servidas desde la app. Cinzel solo en el wordmark BRÚJULA; Inter Tight en títulos; Inter en texto; JetBrains Mono en ids y código.
- **Logo:** los PNG de `logos/`, según `logo.md`, sin redibujar ni vectorizar, y nunca a más de la mitad de su tamaño en píxeles. `TODO(ds-v1)`: SVG maestro del logo.
- **Iconos:** el set del export; nunca lucide-react ni emojis.
- **Tema:** solo claro en la v1. Los tokens oscuros se generan para poder activarlo sin rehacer nada.
- **Reglas:** prohibidos los colores en crudo y las paletas por defecto de Tailwind; `npm run lint:tokens` debe pasar. Estados con forma y palabra además de color; foco visible; cifras tabulares; nada por debajo de 13 px; WCAG 2.2 AA.

---

## 14. Entornos, CI/CD y pruebas

- **Local:** emuladores de Firebase (auth, firestore, pubsub, ui) con `firebase emulators:start`; servidores falsos de Odoo (JSON-2 + webhooks firmados), Avocat y Norte (contrato 7.2); seed con 3 tenants de ejemplo. `npm run dev` levanta todo.
- **prd:** único entorno en la nube. Despliegue manual con aprobación desde `main`; la rama `dev` solo ejecuta CI, no despliega.
- **Sin entorno de pruebas en la nube:** todo se prueba en local con emuladores antes de llegar a `main`. En prd existe un tenant interno de pruebas (`tn_mfw-demo`), conectado a un Odoo de pruebas, que nunca recibe datos de clientes reales; las pruebas en prd se hacen solo con él.
- **CI** (`.github/workflows/ci.yml`): lint, type-check, tests unitarios e integración contra emuladores, `lint:tokens`, `terraform fmt -check` y `validate`, build de imágenes.
- **Pruebas mínimas:**
  - Unitarias: HMAC (firma válida, alterada, fuera de ventana, nonce repetido), reglas Q01–Q09, filtrado por contrato, máquina de estados de provisión, enmascarado del logger.
  - Integración: los flujos A, B, C, D y E de punta a punta contra emuladores y servidores falsos.
  - Seguridad: un evento con `tenant_id` ajeno nunca llega a otro tenant; ningún secreto aparece en logs (test que busca patrones de clave).

---

## 15. Plan de construcción y criterios de aceptación

| Hito | Contenido | Hecho cuando |
| --- | --- | --- |
| H0 Base | Monorepo, CLAUDE.md, ADRs, CI, design system (real o provisional), entorno local | `npm run dev` levanta todo; CI verde; `lint:tokens` pasa |
| H1 Entrada segura | `ingress` + `packages/shared` (sobre, HMAC, logger) | Los 4 casos de firma tienen test; un aviso válido llega al topic correcto |
| H2 Plano de control | Orquestador, máquina de estados, adaptadores Avocat y Norte, Manglai manual, workflows | Flujo A y D pasan de punta a punta; un producto caído deja al cliente en `provision_parcial` y se recupera al volver |
| H3 Conector ERP | Cliente JSON-2, registro de credencial, carga inicial reanudable, lectura tras aviso | Flujo E pasa con 5.000 materiales falsos; cortar y relanzar retoma desde el cursor |
| H4 Plano de datos | Canonización, QAQC v0, cuarentena, aparcado, contratos, entrega, lineage | Flujo B pasa; cada regla Q01–Q09 tiene un caso que va a cuarentena o aparcado |
| H5 Retorno | Webhook de producto, writeback en `x_brujula_*`, anti-eco | Flujo C pasa y el eco no genera un segundo envío |
| H6 Consola y portal | Pantallas MVP de 13.1 sobre los datos reales de los emuladores, con roles de la sección 2 | Cada pantalla MVP funciona con datos del seed; un `mfw_viewer` no puede ejecutar acciones |
| H7 Infraestructura | Terraform de `GCP-SETUP.md` y `deploy.yml` | `terraform validate` pasa en prd; nada se aplica sin intervención humana |
| H8 Módulo Odoo | `integrations/odoo/brujula_connector` (campos `x_brujula_*`, envío firmado) | Instalable en un Odoo 19 de pruebas; el aviso firmado pasa la verificación de ingress |

---

## 16. Fuera de alcance en la v1

Transaccional completo (pedidos, entregas, stock), Sur, WM Suite y Manglai como destinos de datos (solo provisión, ADR 0024), SSO corporativo (salvo Google con dominio alojado, más adelante, ADR 0029), conciliación automática, uso y facturación por cliente, editor del modelo canónico, sistemas en PLANNED o WAITING_API (el catálogo los muestra y admite borradores, pero no se publican), CMEK y cuotas por cliente, `platform_support`.

---

## 17. Supuestos y datos pendientes

| Tema | Supuesto | Dato real pendiente |
| --- | --- | --- |
| Versión de Odoo | Odoo 19 (JSON-2) en MFW y en el cliente piloto | Confirmar versión de Odoo MFW |
| Disparador del alta | Campos `x_brujula_cliente` y `x_brujula_soluciones` en `res.partner` | ¿O `sale.subscription`? |
| APIs de productos | Contrato 7.2 | Contratos reales de Avocat y Norte |
| Manglai | Modo asistido (tareas) | ¿Tiene API? |
| Fallo parcial | Alta parcial + reintentos 24 h + alerta | — |
| Disponibilidad | 99,5 % | Validar con negocio |
| Dominios | `connect-brujula.madcloudconsulting.com` (consola y portal, por Firebase Hosting) y `hooks-brujula.madcloudconsulting.com` (webhooks, por el balanceador con Cloud Armor) | Decidido el 15 dic 2026 |
| Proyecto GCP | Uno solo, `brujula-mfw`, en la organización y la facturación de MAD Cloud | Acuerdo escrito MAD Cloud–MFW: encargo del tratamiento de datos de clientes de MFW y plan de traspaso del proyecto a MFW |
| Entornos | Solo `prd` + local con emuladores; tenant de pruebas `tn_mfw-demo` | Añadir `dev` en la nube antes de conectar el primer cliente real (recomendado) |
| Repositorio | `github.com/andreslevano/mfw-brujula-connect`, con acceso para MFW | Mismo plan de traspaso que el proyecto |
| Identidad | Identity Platform con multi-tenancy (ADR 0028). El nivel de proyecto es solo de la plataforma, con TOTP. Hay un tenant por cliente y uno por portal de cliente final. En todos: enlace de email sin contraseñas, y registro y borrado desactivados. Las cuentas las crea el servidor: por invitación (ADR 0025), por dominio verificado (ADR 0029), por la provisión (portales) o por el bootstrap (ADR 0032). Un email, una identidad | Comprobar el enlace de email con TOTP (C12) |
| Dueño de la plataforma | MAD Cloud; primer `platform_owner` creado por el workflow `bootstrap-plataforma` | Acuerdo MAD Cloud–MFW (C1); lockup de plataforma sin la marca de MFW (C2) |
| Odoo 16–18 | PLANNED: no tienen JSON-2 | Adaptador JSON-RPC y módulo para esas versiones |
| Clave web de Firebase | Identificador público, no secreto. Variable de GitHub `FIREBASE_WEB_API_KEY`, incrustada al construir la consola como `NEXT_PUBLIC_FIREBASE_*`; nunca en el código. Restringida a los dominios de la consola y a Identity Toolkit y Token Service | — |
| URL del Odoo de MFW | Vacía en el primer despliegue: la conexión queda desactivada y no hay altas ni bajas automáticas | URL real |
| Design system | Export de Claude Design en `design-system/v1/claude-design/` | SVG maestro del logo |
| Sistemas de producto | Uno por producto de MFW, solo para el cliente MobilityForWork; el `tenant_id` del evento elige la cuenta | — |
| Webhook genérico | Lo crea el `customer_admin`, solo hacia los dominios que `platform_owner` permite a ese cliente | Lista inicial por cliente |
| Credenciales de terceros | Aviso a los 80 y 85 días; a los 90, la conexión se pausa y los eventos se aparcan | — |

---

## 18. Referencias

- `docs/definicion/GCP-SETUP.md`: qué crear en GCP y qué hacer a mano.
- `docs/definicion/maqueta-brujula-connect.html`: maqueta clicable (abrir en navegador).
- `docs/definicion/PROMPT-CLAUDE-CODE.md`: prompt de construcción.
- Patrón de convenciones: `../avocat` (CLAUDE.md, `design-system/v4`, `lint:tokens`, CI).
