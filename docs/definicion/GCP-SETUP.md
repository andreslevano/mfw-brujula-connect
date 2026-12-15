# Brújula Connect — Qué crear en GCP para la v1

Región por defecto: `europe-southwest1` (Madrid). Antes de aplicar, verificar disponibilidad por servicio; si alguno no está en Madrid (por ejemplo Vertex AI Gemini o Workflows), usar `europe-west1` solo para ese servicio y documentarlo.

## Lo que haces tú a mano (una vez)

1. **Cuenta y facturación.** Cuenta de Firebase/GCP de MAD Cloud, que aloja y opera Brújula por encargo de MFW (dueña del producto). Dejar por escrito el encargo del tratamiento de datos y cómo se traspasa el proyecto a MFW cuando toque (añadirla como propietaria o mover el proyecto a su organización).
2. **Un proyecto.** `brujula-mfw` (número 487039406581), en la organización `madcloudconsulting.com` y en la misma cuenta de facturación que Avocat y Publika (Blaze). No hay entorno de pruebas en la nube: se prueba en local con emuladores y, en prd, solo con el tenant interno `tn_mfw-demo`. Recomendado añadir `brujula-dev` antes del primer cliente real.
3. **Presupuesto y alertas.** 50 EUR al mes para `brujula-mfw`, con avisos al 50 %, 90 % y 100 % (comando en `docs/REPORT.md`).
4. **Bucket para el estado de Terraform.** `brujula-mfw-tfstate`, versionado activado. Lo crea `scripts/bootstrap-gcp.sh`, junto con el paso 5.
5. **Workload Identity Federation para GitHub Actions.** Pool y provider ligados al repo; así el CI despliega sin claves JSON.
6. **Dominio.** `connect-brujula.madcloudconsulting.com` para la consola y el portal (dominio personalizado de Firebase Hosting) y `hooks-brujula.madcloudconsulting.com` para los webhooks (registro A hacia el balanceador). Ambos con certificado gestionado; los registros DNS están en `docs/REPORT.md`.
7. **Políticas de organización (si hay organización).** Prohibir la creación de claves de service account y restringir el uso compartido por dominio.

## Firebase (igual que los demás proyectos)

El proyecto de GCP `brujula-mfw` es también el proyecto de Firebase. Firebase gestiona cuatro cosas; Terraform no las toca, para que no haya dos dueños del mismo recurso:

| Lo gestiona Firebase | Cómo |
| --- | --- |
| Base de datos Firestore (por defecto) | Creada en la consola en `europe-southwest1`; reglas e índices desde el repo con `firebase deploy --only firestore` |
| Authentication con Identity Platform | Consola: proveedores, multi-tenancy, dominios autorizados. Los tenants de cliente los crea la provisión, no la consola |
| Hosting de la consola | `firebase deploy --only hosting`; Hosting reescribe todo al servicio Cloud Run `console` en `europe-southwest1` (no `frameworksBackend` en `us-central1`, para no sacar datos de la UE) |
| Emuladores locales | `firebase emulators:start` (auth, firestore, pubsub, ui) |

Ficheros en la raíz del repo: `.firebaserc` con alias `prd`, `firebase.json`, `firestore.rules` (todo denegado desde cliente: solo acceden los servicios) y `firestore.indexes.json`. Sin `storage.rules`: Brújula no usa el bucket por defecto de Firebase.

### Identidad (Identity Platform)

- **Proyecto.** Proveedor email con enlace (sin contraseña), registro desde el navegador desactivado y multi-tenancy permitida. Aquí entra el equipo de MFW; sus cuentas y su `role` se crean a mano.
- **Un tenant por cliente.** Lo crea el orquestador en el alta (`services/orchestrator/src/identity.ts`) con la API REST, en una sola llamada: enlace de email activo, sin usuarios anónimos y con `client.permissions.disabledUserSignup` y `disabledUserDeletion` a `true`. El SDK de Admin no permite fijar esto último. No se crean tenants a mano.
- **Dominios autorizados.** `localhost`, `brujula-mfw.firebaseapp.com`, `brujula-mfw.web.app` y `connect-brujula.madcloudconsulting.com`. Valen para todos los tenants.
- **Clave web.** La de la app web "brujula console". Es un identificador público, no un secreto: va en la variable de GitHub `FIREBASE_WEB_API_KEY` y se incrusta al construir la imagen de la consola como `NEXT_PUBLIC_FIREBASE_API_KEY`, junto con `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` y `NEXT_PUBLIC_FIREBASE_PROJECT_ID`. Nunca en el código. Se restringe a los dominios de la consola y a Identity Toolkit y Token Service (`docs/REPORT.md`; propuesta de Terraform en `infra/terraform/propuestas/browser-key.tf`).

### Conexiones aún sin URL

`ODOO_MFW_URL`, `AVOCAT_URL` y `NORTE_URL` pueden ir vacías. Los servicios arrancan igual y esa conexión queda desactivada: sin Odoo de MFW no hay altas ni bajas automáticas, y la provisión de un producto sin URL se trata como producto caído (reintentos, ADR 0005). En el primer despliegue, las tres van vacías.

## Lo que crea Terraform (`infra/`)

### APIs a habilitar
`run`, `pubsub`, `workflows`, `workflowexecutions`, `secretmanager`, `firestore`, `cloudkms`, `bigquery`, `storage`, `cloudscheduler`, `artifactregistry`, `cloudbuild`, `compute` (load balancer), `identitytoolkit` (Identity Platform), `aiplatform` (Vertex AI), `iamcredentials`, `logging`, `monitoring`.

### Recursos

| Recurso | Para qué | Notas |
| --- | --- | --- |
| Artifact Registry (Docker) `brujula` | Imágenes de los servicios | Una por región |
| Cloud Run: `ingress`, `orchestrator`, `pipeline`, `erp-connector`, `console` | Servicios de la v1 | `ingress` y `console` solo aceptan tráfico del load balancer; el resto, solo interno |
| External HTTPS Load Balancer + serverless NEG + certificado gestionado | Entrada pública a `ingress` y `console` | — |
| Cloud Armor (política de seguridad) | WAF, rate limiting, reglas OWASP | Se aplica al load balancer. API Gateway no admite Cloud Armor; por eso se usa el load balancer |
| Pub/Sub: `control.cliente`, `data.erp.changed`, `data.material`, `data.proveedor`, `data.bom`, `data.almacen`, `data.resultado`, `data.writeback` + un topic `-dlq` por cada uno | Bus de eventos (definición, sección 6.2) | Suscripciones push con autenticación OIDC hacia Cloud Run; ordering keys activadas; 10 intentos antes de la DLQ |
| Cloud Workflows: `alta-cliente`, `baja-cliente` | Orquestación con estado y reintentos | — |
| Firestore | — | No lo crea Terraform: lo crea Firebase (ver sección Firebase). Terraform solo da permisos a las service accounts |
| BigQuery dataset `audit` | Lineage inmutable (hashes y claves, sin payload) | Tabla particionada por día; retención 5 años |
| Cloud Storage `brujula-mfw-payloads` (`<proyecto>-payloads`) | Payloads de cuarentena y carga inicial | Lifecycle: borrar a los 30 días; acceso uniforme |
| Secret Manager | Fijos: `odoo-mfw-webhook-hmac`, `odoo-mfw-api-key`, `oauth-client-avocat`, `oauth-client-norte`, `product-norte-webhook-hmac`. Por tenant, creados en tiempo de ejecución: `erp-<tenant>-api-key`, `erp-<tenant>-webhook-hmac` | Rotación programada; acceso por secreto, no por proyecto |
| Cloud KMS (keyring `brujula`, clave `data`) | Cifrado de Firestore, BigQuery y Storage | Rotación anual |
| Cloud Scheduler | Rotación de claves ERP (diario), conciliación (03:00), limpieza | Llama a Cloud Run con OIDC |
| Service accounts (una por servicio) | Mínimo privilegio | `ingress`: solo publicar en Pub/Sub; `orchestrator`: Workflows, Firestore, secretos de productos; `erp-connector`: secretos `erp-*`; etc. |
| Identity Platform (multi-tenant) | Login de la consola (MFW) y del portal (clientes) | SSO completo en fase 2 |
| Vertex AI (Gemini) | Propuestas de mapping | Solo se envían nombres y ejemplos enmascarados, nunca datos sensibles |
| Cloud NAT + IP estática de salida (+ conector VPC sin servidor) | Que los clientes puedan permitir en su Odoo solo la IP de Brújula | Opcional en el MVP; recomendable antes del primer cliente real |
| Monitoring: alertas | Mensajes en DLQ, errores 5xx, latencia p95, secretos por caducar, presupuesto | Canal: email del equipo |

## Fuera de GCP, también necesario para la v1

- **Odoo MFW:** confirmar la versión; instalar el módulo `brujula_connector` (campos `x_brujula_*` y aviso firmado, ver definición 7.1); crear la API key del usuario de servicio de Brújula.
- **Avocat y Norte:** API de provisión (crear tenant y usuario, revocar) y un cliente OAuth2 para Brújula en cada uno.
- **Cliente piloto:** Odoo 19 con un usuario de servicio para Brújula y campos `x_brujula_*` donde se escriben los resultados.
- **Repositorio GitHub:** junto a los demás proyectos de MAD Cloud, con acceso para MFW; su traspaso sigue el mismo acuerdo que el proyecto.
