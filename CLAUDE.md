# Brújula Connect — Referencia para Claude Code
**Actualizado:** 2 ene 2027 | **Fuente de verdad:** `docs/definicion/BRUJULA-DEFINICION.md` (v1.4)

---

## ESTADO ACTUAL

- **Versión:** v1 (hitos H0 a H8) más la plataforma multicliente, en producción. Detalle en `docs/PROGRESS.md` y `docs/REPORT.md`.
- **Plataforma multicliente** (v1.4, `docs/diseno/PLATAFORMA-MULTICLIENTE.md`, plan del §9): PR 1 a 12 hechos y desplegados. Punto 7 (rol IAM de la consola): paso 1 en prd; el paso 2 se revirtió porque al papel propio le falta un permiso para las cuentas dentro de un tenant (ADR 0033). Estado por PR en `docs/PROGRESS.md`; operación en `docs/OPERACION.md`.
- **Producción:** proyecto `brujula-mfw`, desplegado desde `main` con el workflow `deploy` y aprobación en el entorno `prd`.
- **URL oficial:** `https://brujula-mfw.web.app`, sin dominios propios por ahora. `connect-brujula` está preparado e inactivo; `hooks-brujula` necesita DNS antes de la primera conexión real de un ERP (`docs/REPORT.md`).
- **Ramas:** se trabaja en `dev`; `main` solo recibe lo aprobado y es la única que despliega. Remoto en GitHub, público: nada de emails, URLs reales ni secretos en el código, los docs ni los registros.

---

## PROYECTO

Hub de integración de MobilityForWork (MFW), operado por MAD Cloud. Conecta el Odoo de cada cliente con las soluciones que contrata (Avocat, Norte, Sur, WM Suite, Manglai). No es un data lake ni sustituye al ERP: transporta, valida y deja rastro.

Cinco flujos: **A** alta de cliente, **B** dato maestro, **C** retorno de resultados, **D** baja, **E** carga inicial.

### Stack
- TypeScript estricto, Node 20, monorepo con npm workspaces. Los paquetes se consumen desde su código fuente (`exports: ./src/index.ts`).
- Servicios: Fastify 5 en Cloud Run. Validación: zod 4 en todos los bordes.
- Consola y portal: Next.js 14 App Router, React 18, Tailwind 3.
- GCP: Pub/Sub, Workflows, Firestore, BigQuery, Cloud Storage, Secret Manager, KMS, Identity Platform, Vertex AI. Región `europe-southwest1`.
- Módulo Odoo 19 en Python: lo único que no es TypeScript.

---

## DECISIONES CLAVE

Cada una tiene su ADR en `docs/adr/`.

| Decisión | ADR |
|---|---|
| Avocat y Norte por el contrato 7.2; en local, servidores falsos | 0003 |
| Manglai, Sur y WM Suite con tareas manuales | 0004 |
| Un producto caído no bloquea el alta; reintentos 24 h | 0005 |
| Solo local y prd; `loadRuntime` impide mezclarlos | 0009 |
| `control.cliente` viaja con un `tenant_id` provisional | 0013 |
| Misma versión y contenido distinto: se procesa | 0015 |
| La IA solo propone mappings, nunca correcciones de datos | 0016 |
| La consola entra por Hosting; los webhooks, por el balanceador | 0018 |
| Conexiones configurables (en construcción) | 0021 |
| Design system desde el export de Claude Design | 0022 |
| Una cola de entrega compartida por destino | 0023 |
| Sur, WM Suite y Manglai: solo provisión | 0024 |
| El equipo de MFW entra solo por invitación; no hay registro en la web | 0025 |
| Plataforma multicliente de MAD Cloud: `customer_id` (cliente) sobre `tenant_id` (cliente final) | 0026 |
| Roles `platform_*` y `customer_*`; la plataforma entra con enlace de email, sin segundo factor | 0027 |
| Un tenant de Identity Platform por cliente; nivel de proyecto solo plataforma | 0028 |
| Entrada automática por dominio verificado, solo como `customer_viewer` | 0029 |
| Catálogo con estados LIVE, PLANNED y WAITING_API; solo LIVE se publica | 0030 |
| La plataforma no ve credenciales, payloads ni datos sin enmascarar; cada vista se audita | 0031 |
| La consola irá con un papel IAM propio, `brujulaConsoleIdentity`; hasta encontrar el permiso que falta para los tenants, conserva los amplios (`console_identity_narrow = false`) | 0033 |
| Primer `platform_owner` por el workflow `bootstrap-plataforma` | 0032 |

---

## DESIGN SYSTEM v1

Fuente de verdad: el export de Claude Design en `design-system/v1/claude-design/` (ADR 0022). `npm run tokens` traduce su `tokens.json` a las clases de rol (tabla `ROLES` de `scripts/build-tokens.mjs`) y genera `tailwind.config.ts`, `src/styles/globals.css`, `src/lib/tokens.ts` y `src/components/ui/icons.ts`. También copia las fuentes a `public/fonts` y los logos a `public/brand`. No editar los generados ni las copias.

- **Color:** sin colores en crudo ni paletas de Tailwind. Solo clases de rol: `bg-surface`, `text-text-muted`, `bg-action-primary text-on-action-primary`, `text-danger-text bg-danger-subtle`, `text-link`.
  - `alert` (coral) es el acento de alerta del export: solo de fondo, con `text-on-alert`. Nunca como texto ni su hex en crudo.
  - `norte`, `sur` e `ia` solo en identidad de módulo y propuestas de IA.
  - La paleta de partida (`#00463C`, `#E6F5C8`) está prohibida en todo el código.
- **Tipografía:** Cinzel (`font-wordmark`) solo en el wordmark BRÚJULA. Títulos en Inter Tight (`font-heading`, `text-page-title`, `text-section-title`, `text-subsection`). Texto en Inter (`text-body`, `text-secondary`, `text-label`). Ids y código en JetBrains Mono.
- **Logo:** `components/brand/lockup.tsx`, con los PNG tal cual y nunca a más de la mitad de su tamaño en píxeles (`displaySize` lo impide).
- **Iconos:** `components/ui/icon.tsx` con el set del export. Nunca lucide-react ni emojis; si falta un icono, se pide a diseño y se anota en el PR.
- **Estados:** todo estado lleva forma y palabra además de color. Cifras con `tabular-nums`. Nada por debajo de 13 px. No quitar el foco visible.
- **Tema:** solo claro (`data-theme="light"` en `layout.tsx`). El oscuro está generado pero no se activa.
- **Componentes:** `src/components/ui`. Antes de crear otro, mirar si ya existe.
- **Textos:** en español, de tú, en minúscula de frase. Números `1.234,5`, fechas `13 dic 2026`, 24 h: siempre con `src/lib/format.ts`.
- **Antes de cerrar un cambio de interfaz:** `npm run lint:tokens`, teclado, 390 px y `npm run screenshots -- --strict --out capturas/despues` con `npm run dev` levantado.

---

## ARQUITECTURA DE ARCHIVOS

```
apps/console/src/
  app/(mfw)/             consola de un cliente (exige customer_*, en el tenant de su cliente)
  app/plataforma/        consola de la plataforma (exige platform_*, token del nivel de proyecto): clientes, conexiones,
                         salud, accesos y equipo; platform_support en solo lectura, cada vista en audit.access_events
  app/portal/            portal del cliente final (exige end_client_admin)
  app/api/acceso/        pide el enlace de acceso; el servidor decide el tenant
  app/api/session/       canje del token por la cookie __session
  lib/permissions.ts     quién puede hacer qué
  lib/actions.ts         todas las acciones de servidor, siempre a través de run(permiso, …)
services/
  ingress/               webhooks firmados → Pub/Sub
  orchestrator/          altas, bajas, tareas, usuarios
  pipeline/              canonización, QAQC, cuarentena, aparcado, contratos, entrega
  erp-connector/         Odoo JSON-2: lectura, carga inicial, escritura de resultados, claves
packages/
  shared/                sobre, HMAC, logger, OAuth, OIDC, Firestore, lineage, secretos
  canonical-model/       entidades, reglas Q01–Q09, contratos de datos, lectura de Odoo
  config/                sistemas, conexiones versionadas, catálogo de tipos, ciclo de vida, auditoría (ADR 0021)
  connectors/            OdooClient, adaptadores de provisión y de entrega
integrations/odoo/       módulo brujula_connector
workflows/               alta-cliente.yaml, baja-cliente.yaml
infra/terraform/         envs/prd y modules/*
dev/                     arranque local, seed y servidores falsos
tests/integration/       flujos A a E, seguridad y consola contra emuladores
```

Cada servicio tiene `app.ts` (rutas), `compose.ts` (dependencias) y `main.ts` (arranque). Lo externo entra por interfaces, con versión local y versión GCP.

---

## MODELO DE EVENTOS

Todo mensaje lleva el sobre de la sección 6.1 (`packages/shared/src/envelope.ts`).

| Topic | De → a |
|---|---|
| `control.cliente` | ingress → orchestrator |
| `data.erp.changed` | ingress → erp-connector |
| `data.material`, `data.proveedor`, `data.bom`, `data.almacen` | erp-connector → pipeline |
| `data.resultado` | ingress → pipeline |
| `data.writeback` | pipeline → erp-connector |
| `data.delivery` | pipeline → pipeline: una entrega a un destino; clave de orden `destino:tenant:objeto:clave` |

- Cada topic tiene su `-dlq`, tras 10 intentos. La tabla está en `packages/shared/src/topics.ts` y en `infra/terraform/modules/pubsub-topics/topics.json`; un test las compara.
- Entrega al menos una vez: todo consumidor pasa por `ProcessedEvents`.
- Anti-eco, tres barreras: `origin: "brujula"`, versión ya escrita (`writeback_state`) y contenido ya entregado (`record_state.delivered`).

---

## FIRESTORE SCHEMA

Esquemas zod en `packages/shared/src/db.ts`; acceso siempre con `Db`. Ningún secreto ni dato del ERP: solo referencias, claves y hashes.

```
tenants/{tenantId}
  provisioning/{product}        estado por producto
  erp_connection/current        URL y referencias a secretos
  initial_load/{runId}/batches  cursor, recuentos, informe
quarantine/{id}  parked/{id}  mappings/{tenant}_{objeto}_{producto}  tasks/{id}
failed_messages/{topic}__{evento}__{destino}   entregas fallidas: metadatos; el mensaje, en Storage
record_state/{id}  writeback_state/{id}                  técnicas (ADR 0017)
systems/{sysId}                  sistema: tipo, dueño {customer_id, tenant_id|null}, config y referencia al secreto
connections/{conId}              customer_id, tenant_id|null, origen, versión publicada, historial, rev
  versions/{n}                   borrador | validada | publicada | sustituida
  targets/{targetId}             destino activo o no (estado de ejecución)
config_epoch/{tenantId o customerId}  sube al publicar: invalida cachés
processed_events/{consumidor}__{evento}  nonces/{id}     con TTL
domains/{dominio}  pending_joins/{uid}                  entrada por dominio (§4.4); local_dns/{dominio} solo en local
breakers/{destino}                                       disyuntor por destino (5 fallos → 5 min)
customers/{cus}
  members/{uid}                 rol y estado de cada persona del cliente
  invitations/{sha256 del token}  invitaciones del cliente, con TTL (ADR 0025 y 0028)
identities/{sha256 del email}   dónde tiene cuenta cada email: plataforma, cliente o portal (ADR 0028)
staff_invitations/{…}           antiguas, sin uso desde el PR 2; las borra el TTL
```

BigQuery, dataset `audit`: `lineage`, `config_changes` y `access_events` (cada vista de plataforma deja su evento). Solo inserción.

`firestore.rules` deniega todo acceso desde el navegador.

---

## SEGURIDAD

Las 12 reglas de la sección 11 no se negocian. En la práctica:

- Los secretos se leen con `SecretStore` y nunca se registran, se guardan en Firestore ni se devuelven, salvo el secreto del webhook, que se enseña una vez al registrar el ERP.
- El tenant sale de la credencial o de la sesión, nunca de lo que diga el cuerpo o el formulario.
- Nada sale hacia un producto sin pasar por `filterByContract`.
- En Odoo solo se escriben campos `x_brujula_*`; `OdooClient.write` rechaza el resto.
- A la IA solo van nombres de campo y ejemplos pasados por `maskSample`.
- En los tests, valores evidentes: `test-only-…`.
- Nunca `terraform apply`, `firebase deploy` ni `gcloud` contra proyectos reales desde una sesión de desarrollo.

---

## VARIABLES DE ENTORNO (solo nombres)

`BRUJULA_ENV`, `GOOGLE_CLOUD_PROJECT`, `PORT`, `LOG_LEVEL`, `SERVICE_AUDIENCE`, `ALLOWED_CALLERS`, `ORCHESTRATOR_URL`, `PIPELINE_URL`, `ERP_CONNECTOR_URL`, `ODOO_MFW_URL`, `AVOCAT_URL`, `NORTE_URL`, `WORKFLOWS_LOCATION`, `VERTEX_LOCATION`, `VERTEX_MODEL`, `HOOKS_PUBLIC_URL`.

Al construir la consola (públicas, se incrustan en el navegador): `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`.

`ODOO_MFW_URL`, `AVOCAT_URL` y `NORTE_URL` pueden ir vacías: la conexión queda desactivada.

Solo en local: `BRUJULA_DEMO`, `BRUJULA_LOCAL_DIR`, `BRUJULA_LOG_FILE`, `INGRESS_URL`, `PARK_RETRY_MS` y las de los emuladores. Las pone `dev/config.ts`; no hace falta ningún `.env`.

---

## COMANDOS

```bash
npm run dev                # todo el entorno local en http://127.0.0.1:3000
npm run dev:check          # lo levanta, comprueba y termina
npm run lint && npm run lint:tokens && npm run type-check
npm test                   # unitarios
npm run test:integration   # flujos contra emuladores; con `npm run dev` cerrado
npm run verify             # todo, como en CI
npm run tokens             # regenera los ficheros del design system
npm run deps:lock          # tras cambiar dependencias (npm 10 falla al resolver vitest 4)
python3 -B -m unittest discover integrations/odoo/tests
terraform -chdir=infra/terraform/envs/prd init -backend=false && terraform -chdir=infra/terraform/envs/prd validate
```
