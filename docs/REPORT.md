# Brújula Connect v1: informe de entrega

14 dic 2026. La v1 funciona de punta a punta en local. Quedan dos hitos parciales: **H0** (la CI no se ha ejecutado en GitHub) y **H8** (el módulo no se ha instalado en un Odoo 19). No se ha desplegado nada ni se ha tocado ningún proyecto real.

## Al día: plataforma multicliente (29 dic 2026)

Lo de abajo es el informe de la v1 en local (14 dic). Desde entonces, Brújula está desplegada en `brujula-mfw` y es una plataforma multicliente de autoservicio ([diseño](diseno/PLATAFORMA-MULTICLIENTE.md)). El detalle de cada PR está en [PROGRESS.md](PROGRESS.md); cómo desplegar y operar, en [OPERACION.md](OPERACION.md).

- **Clientes y acceso:** cada cliente tiene su tenant de Identity Platform y sus roles (administrador, operador y auditor). Entra por invitación o por un dominio verificado por TXT.
- **Configuración por el cliente:** el cliente da de alta sus sistemas y guarda sus credenciales en Secret Manager. También crea conexiones con destinos, objetos, campos y filtros, que valida, simula y publica con versiones y vuelta atrás. La IA solo propone mappings.
- **Operación:** estado por destino en las últimas 24 horas y entregas fallidas con reintento. Las alertas van a Cloud Monitoring.
- **Clientes finales de la v1:** pueden pasar a una conexión tras una comprobación de paridad, y también volver.
- **Plataforma:** propietario y soporte, este en solo lectura. Ven clientes, conexiones y salud de todos, más los accesos y el equipo. Cada vista deja su evento en `audit.access_events`.
- **Historial:** cada sistema y cada conexión enseña su historial de cambios. Auditoría reúne los de todo el cliente, sacados de `audit.config_changes`, con el antes y el después de cada campo.

Sigue pendiente:
- acotar el rol IAM de la consola;
- instalar el módulo en un Odoo 19 real (H8);
- actualizar Next.js (punto 3).

## Lo que tienes que decidir o saber

1. **Probar el módulo Odoo.** Solo está verificada su firma contra `ingress`. Antes de usarlo, instálalo en un Odoo 19 de pruebas y pasa sus tests (comando en el apartado H8).
2. **Por dónde entra la consola.** La definición dice Firebase Hosting; `GCP-SETUP.md`, balanceador con Cloud Armor. No son compatibles. He seguido la definición, así que la consola queda accesible desde internet sin Cloud Armor; los webhooks sí lo llevan. Se cambia con `console_entry` ([ADR 0018](adr/0018-entrada-de-la-consola.md)).
3. **Next.js 14 tiene avisos de seguridad sin parche en esa rama**: `npm audit` da 1 crítico y 1 alto en dependencias de producción. He reducido la exposición, pero recomiendo actualizar antes de abrir el portal a clientes ([ADR 0020](adr/0020-next-14.md)).
4. **Varias piezas de GCP se estrenarán en prd**: BigQuery, Secret Manager, Workflows, OIDC, IAM, Cloud Armor y Gemini no tienen emulador. Recomiendo crear un proyecto de pruebas antes del primer cliente real.
5. **Los commits no son puntos de control.** Pediste cerrar cada hito con todo en verde y su commit. Los guardé todos al final, agrupados por hito; solo el conjunto está verificado.

## Estado de los hitos

| Hito | Estado | Tests que lo cubren |
| --- | --- | --- |
| H0 Base | Parcial | `npm run dev:check`, `tests/unit/consistency.test.ts` (contraste, coherencia con Terraform), `lint:tokens` |
| H1 Entrada segura | Hecho | `services/ingress/test`, `packages/shared/test` |
| H2 Plano de control | Hecho | `tests/integration/flow-a-d.test.ts`, `services/orchestrator/test` |
| H3 Conector ERP | Hecho | `tests/integration/flow-e.test.ts`, `packages/connectors/test` |
| H4 Plano de datos | Hecho | `tests/integration/flow-b-c.test.ts`, `packages/canonical-model/test`, `services/pipeline/test`, `tests/integration/security.test.ts` |
| H5 Retorno | Hecho | `tests/integration/flow-b-c.test.ts` |
| H6 Consola y portal | Hecho | `tests/integration/console.test.ts` (roles, sesión, aislamiento entre clientes) y revisión en navegador |
| H7 Infraestructura | Hecho | `terraform fmt` y `validate`, `tests/unit/consistency.test.ts` |
| H8 Módulo Odoo | Parcial | `tests/integration/odoo-module.test.ts`, `integrations/odoo/tests` |

Última ejecución: 110 tests unitarios, 53 de integración (dos veces seguidas) y 4 de Python, todos en verde, con lint, tipos y build.

**No verificado:** ejecución de la CI y del despliegue en GitHub, construcción de las imágenes Docker (sí los pasos que contienen, fuera de Docker), `terraform plan`, acceso por enlace de email, APIs reales de Avocat y Norte, JSON-2 contra un Odoo real, rotación automática de claves en Odoo y los objetivos de rendimiento de la sección 12.

Para cerrar H8, en un Odoo 19 de pruebas con `integrations/odoo` en la ruta de addons:

```bash
odoo-bin -d pruebas -i brujula_connector --test-tags /brujula_connector --stop-after-init
```

## Levantar el entorno local

Hace falta Node 20 o posterior y Java 11 o posterior.

```bash
npm ci
npm run dev
```

Abre http://127.0.0.1:3000. Se entra eligiendo un usuario de ejemplo, sin contraseña. `Ctrl+C` cierra todo. Los datos se crean de nuevo en cada arranque.

### Flujo A: alta

1. Entra como **Administrador MFW** y abre **Alta simulada**.
2. Crea un cliente en España con el identificador `B99000457` y marca Norte y Manglai.
3. En **Clientes** aparece en unos segundos. Su ficha muestra Norte activo y Manglai pendiente de una tarea manual; ciérrala en **Tareas manuales**.
4. Para ver un producto caído: `curl -X POST http://127.0.0.1:4203/_dev/down/on`, crea otro cliente y quedará en provisión parcial. Con `/down/off` se recupera solo en unos minutos, o al momento con **Reintentar**.

### Flujo B: dato maestro

```bash
curl -X POST http://127.0.0.1:4201/andes/_dev/product.product/8 -H 'content-type: application/json' -d '{"weight": 4.2}'
```

En **Flujos de datos**, abre la traza del material `MAT-UVA-0008`: recepción, lectura, validación, enrutado y entrega. En **Cuarentena** hay errores a propósito de Envases Ibéricos: al aplicar la propuesta del material `MAT-ENV-0042`, la lista de materiales que lo esperaba deja de estar aparcada.

### Flujo C: retorno

Norte calcula la huella de cada material que recibe y la devuelve sola. En **Flujos de datos** se ve como `huella`, con destino `erp`. Para comprobar lo que ha quedado en Odoo:

```bash
curl http://127.0.0.1:4201/andes/_dev/product.product
```

### Flujo D: baja

```bash
curl -X POST http://127.0.0.1:4201/mfw/_dev/res.partner/101 -H 'content-type: application/json' -d '{"x_brujula_cliente": false}'
```

Agrícola Los Andes pasa a baja en curso. Se completa al cerrar la tarea manual de Sur. Su usuario del portal ya no puede entrar.

### Flujo E: carga inicial

1. Entra como **Portal de Café Altura S.A.C.**
2. Conecta con la URL `http://127.0.0.1:4201/cafe`, el usuario `brujula` y la clave `test-only-erp-key-cafe`.
3. El secreto del webhook se muestra una vez. Al continuar verás el informe de calidad.

El corte y la reanudación con 5.000 materiales se comprueban en `flow-e.test.ts`.

## Primer despliegue en `brujula-mfw`

### Ya hecho (15 dic 2026)

| Qué | Estado |
| --- | --- |
| Proyecto | `brujula-mfw` (487039406581), plan Blaze con la cuenta de facturación de Avocat y Publika (EUR) |
| Firestore | Nativo, `europe-southwest1` |
| Identity Platform | Activado; email con enlace, sin registro desde el navegador, multi-tenancy permitida; dominios autorizados: `localhost`, `brujula-mfw.firebaseapp.com`, `brujula-mfw.web.app` y `connect-brujula.madcloudconsulting.com` |
| Arranque de GCP | `scripts/bootstrap-gcp.sh`: bucket `brujula-mfw-tfstate`, cuenta `brujula-deploy` y federación limitada a `andreslevano/mfw-brujula-connect` |
| Terraform | Aplicado solo `module.apis` y el registro de imágenes `brujula` |
| Despliegue (15 dic 2026) | Completo en el segundo intento (`de0dedf`): 165 recursos, 5 servicios de Cloud Run en marcha, Firestore (reglas e índices) y Hosting desplegados. El primer intento se quedó en 134 recursos: faltaban `roles/pubsub.admin` y `roles/bigquery.admin` en la cuenta de despliegue y los agentes de servicio de Pub/Sub y Workflows (ya en `scripts/bootstrap-gcp.sh`), y Cloud Scheduler no existe en `europe-southwest1` (pasa a `europe-west1`). Balanceador: `8.232.61.194` |
| GitHub | Ramas `dev` y `main`; entornos `prd-plan` y `prd` (con aprobación) limitados a `main`; variables abajo |

Variables del repositorio (públicas: el registro de Actions las muestra):

| Variable | Valor |
| --- | --- |
| `GCP_PROJECT` | `brujula-mfw` |
| `WIF_PROVIDER` | `projects/487039406581/locations/global/workloadIdentityPools/github/providers/github` |
| `DEPLOY_SERVICE_ACCOUNT` | `brujula-deploy@brujula-mfw.iam.gserviceaccount.com` |
| `HOOKS_DOMAIN` | `hooks-brujula.madcloudconsulting.com` |
| `CONSOLE_DOMAIN` | `connect-brujula.madcloudconsulting.com` |
| `FIREBASE_WEB_API_KEY` | Clave web de la app "brujula console" (`firebase apps:sdkconfig WEB --project brujula-mfw`) |

Secretos del repositorio (GitHub los enmascara en el registro). Un email o una URL de un ERP o de un producto nunca van como variable:

| Secreto | Valor |
| --- | --- |
| `ALERT_EMAIL` | Email que recibe las alertas. Obligatorio: sin él, el despliegue se detiene antes de Terraform |
| `ODOO_MFW_URL`, `AVOCAT_URL`, `NORTE_URL` | Sin definir hasta tener la URL; Terraform los toma como vacíos y la conexión queda desactivada |

Se crean con `gh secret set <NOMBRE> -R andreslevano/mfw-brujula-connect`, que pide el valor sin mostrarlo.

### Antes de lanzar `deploy`

1. El repositorio es público, así que los registros de Actions solo enseñan recuentos: ni el plan, ni emails, ni URLs, ni hostnames internos. El fichero del plan no se sube como artefacto.
2. Lanzar el workflow `deploy` desde `main`. Construye las imágenes y hace el plan sin pedir nada; el job `apply` (entorno `prd`) se detiene hasta que lo apruebas.
   - El resumen del job `plan` da solo los recuentos (añadir, cambiar, destruir, reemplazar), la dirección de cada recurso que se destruye o reemplaza (sin valores) y una huella.
   - Para ver el detalle, planifica en local, en solo lectura: `terraform -chdir=infra/terraform/envs/prd plan` con tus credenciales.
   - Al aprobar, `apply` vuelve a planificar y solo aplica si la huella es la misma.
   - Si el plan destruye o reemplaza algo, se detiene, salvo que lances el workflow con `permitir_destruir`.

### Dominios: `brujula-mfw.web.app` es la URL oficial

Decidido el 16 dic 2026: **sin dominios propios por ahora**. La web, la consola, el portal, los enlaces de acceso y los de invitación funcionan en `https://brujula-mfw.web.app`:

- **Enlaces de acceso:** se construyen en el navegador con `window.location.origin`.
- **Invitaciones y portal:** se construyen con `x-forwarded-host`, que Hosting rellena con su dominio.
- **Canonical y Open Graph:** salen del host de la petición, limitado a dominios conocidos.
- **Dominios autorizados de Identity Platform:** `localhost`, `brujula-mfw.firebaseapp.com`, `brujula-mfw.web.app` y `connect-brujula.madcloudconsulting.com`.

**`connect-brujula.madcloudconsulting.com`: preparado e inactivo.**
- Ya está autorizado en Identity Platform.
- Terraform solo lo usa con `console_entry = "load_balancer"`; hoy vale `hosting`.
- Para activarlo con Hosting:
  1. Firebase Hosting > Añadir dominio personalizado.
  2. Crear los registros que indique: suele pedir un TXT `hosting-site=brujula-mfw` y un A hacia `199.36.158.100`. Hay que usar los valores exactos que muestre y borrar antes cualquier otro A, AAAA o CNAME con ese nombre.
  3. Esperar a que el panel diga "Conectado": menos de una hora, como mucho 24 h.
- Si se activa, hay que añadirlo a las restricciones de la clave del navegador (paso 2 de la sección siguiente).

**`hooks-brujula.madcloudconsulting.com`: certificado sin emitir, a propósito.**
- El certificado gestionado del balanceador se queda en `PROVISIONING` o `FAILED_NOT_VISIBLE` mientras no haya DNS.
- **No genera alertas:** ninguna política mira el balanceador ni hay comprobaciones de disponibilidad. Una conexión TLS que falla en el balanceador no llega a Cloud Run, así que no cuenta como 5xx.
- **No añade coste:** los certificados gestionados son gratuitos. Lo que sí se paga, con certificado o sin él, es el propio balanceador:
  - dos reglas de reenvío globales (80 y 443), unos 18 USD al mes;
  - la política de Cloud Armor con sus reglas, unos 16 USD al mes.
  - La IP reservada no se cobra mientras la use una regla.
- Comprobar el estado: `gcloud compute ssl-certificates list --global --project brujula-mfw --format="table(name,managed.status,managed.domainStatus)"`.

**IPs fijas.** Las dos son públicas por naturaleza:

| Nombre | IP | Para qué |
| --- | --- | --- |
| `brujula-entrada` | `8.232.61.194` | Entrada de los webhooks (balanceador con Cloud Armor). El A de `hooks-brujula` apunta aquí |
| `brujula-salida` | `34.175.7.242` | **Salida fija de todos los servicios (Cloud NAT).** Es la IP que un cliente puede poner en la lista de IPs permitidas de su ERP o de su API |

### Antes de la primera conexión real de un ERP

1. **Crear el DNS de los webhooks:** A `hooks-brujula` → `8.232.61.194`, TTL 600.
   - Es la URL (`HOOKS_PUBLIC_URL`) que la consola enseña al registrar un ERP; sin este registro no resuelve.
   - Esperar a que el certificado pase a `ACTIVE` (de 15 a 60 minutos tras resolver, como mucho 24 h).
   - Comprobar:
     - `dig +short A hooks-brujula.madcloudconsulting.com @8.8.8.8` devuelve la IP;
     - un `POST` sin firma a `https://hooks-brujula.madcloudconsulting.com/hooks/odoo-mfw` responde 401.
   - Si el dominio tiene registros CAA, deben permitir `pki.goog`. Hoy no tiene.
2. Dar al cliente la IP de salida `34.175.7.242` por si tiene que permitirla en su ERP.

### Después del despliegue

```bash
TOKEN=$(gcloud auth print-access-token)
H=(-H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: brujula-mfw")
IDP=https://identitytoolkit.googleapis.com
```

1. **Dominios autorizados.** `brujula-mfw.web.app` (la URL oficial) y `connect-brujula.madcloudconsulting.com` (preparado) ya están autorizados. Comprobarlo:
   `curl -s "${H[@]}" $IDP/admin/v2/projects/brujula-mfw/config | jq .authorizedDomains`.
   Si faltara, en la consola: Firebase > Authentication > Configuración > Dominios autorizados > Añadir dominio. Por API, el `PATCH` sustituye la lista entera, así que hay que mandarla completa:
   `curl -s -X PATCH "${H[@]}" -H "content-type: application/json" "$IDP/admin/v2/projects/brujula-mfw/config?updateMask=authorizedDomains" -d '{"authorizedDomains":["localhost","brujula-mfw.firebaseapp.com","brujula-mfw.web.app","connect-brujula.madcloudconsulting.com"]}'`
2. **Restringir la clave del navegador** ("Browser key (auto created by Firebase)", uid `dae1590b-ace7-4735-8422-a333ed47ae40`). Hoy no tiene restricción de origen y vale para la lista larga de APIs que pone Firebase.
   ```bash
   gcloud services api-keys update dae1590b-ace7-4735-8422-a333ed47ae40 --project brujula-mfw \
     --allowed-referrers="https://connect-brujula.madcloudconsulting.com/*,https://brujula-mfw.web.app/*,https://brujula-mfw.firebaseapp.com/*,http://localhost:3000/*" \
     --api-target=service=identitytoolkit.googleapis.com \
     --api-target=service=securetoken.googleapis.com
   gcloud services api-keys describe dae1590b-ace7-4735-8422-a333ed47ae40 --project brujula-mfw --format="yaml(restrictions)"
   ```
   En la consola: Google Cloud > APIs y servicios > Credenciales > esa clave. Restricción de aplicación: sitios web, con los cuatro orígenes. Restricción de API: Identity Toolkit API y Token Service API.
   Se añade `brujula-mfw.firebaseapp.com` a los tres orígenes pedidos porque el enlace del email pasa por ese dominio antes de volver a la consola. Los cambios tardan unos minutos en aplicarse. Después, pedir un enlace en `https://brujula-mfw.web.app/login` y entrar con él.
   La alternativa en Terraform está en `infra/terraform/propuestas/browser-key.tf`, sin aplicar: importa la clave y le pone esas restricciones. Puede que la cuenta de despliegue necesite además `roles/serviceusage.apiKeysAdmin`; el plan lo dirá.
3. **Presupuesto de 50 EUR al mes** (la cuenta de facturación está en EUR). Avisa a los administradores de la cuenta de facturación:
   ```bash
   gcloud services enable billingbudgets.googleapis.com --project brujula-mfw
   gcloud billing budgets create --billing-account=011A54-FD1992-859DD9 --billing-project=brujula-mfw \
     --display-name="brujula-mfw mensual" --budget-amount=50EUR --filter-projects=projects/brujula-mfw \
     --threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0
   ```
4. **Equipo MFW.** Desde el PR 2 entra por invitación en el tenant de MobilityForWork: ver «Despliegue del PR 2». Ya no se crean cuentas a mano.
5. **Tenants de cliente.** Tras el primer alta (empezar por `tn_mfw-demo`), comprobar que el tenant tiene el registro desactivado. El emulador no guarda ese campo, así que solo se puede ver en prd:
   `curl -s "${H[@]}" $IDP/v2/projects/brujula-mfw/tenants | jq '.tenants[] | {displayName, enableEmailLinkSignin, client}'`.
   Debe mostrar `"disabledUserSignup": true`.
6. **Secretos.** Con el Odoo de MFW y los productos aún sin URL, no hace falta ninguno. Cuando lleguen, dar valor a cada secreto con `gcloud secrets versions add` y crear el secreto de GitHub correspondiente (`gh secret set <NOMBRE> -R andreslevano/mfw-brujula-connect`):
   - `odoo-mfw-webhook-hmac` y `odoo-mfw-api-key`, con `ODOO_MFW_URL`;
   - `oauth-client-avocat`, con `AVOCAT_URL`;
   - `oauth-client-norte` y `product-norte-webhook-hmac`, con `NORTE_URL`.

   Los dos `oauth-client-*` son un JSON con `client_id` y `client_secret`. Después, volver a lanzar `deploy`.

### Despliegue del PR 2: identidad y roles

Tras desplegar el PR 2, las cuentas antiguas del nivel de proyecto (`mfw_*`) dejan de entrar. Nadie entra en la consola hasta el paso 3. Los servicios y los webhooks no dependen de esto. En este orden:

1. **Secreto del propietario.** En GitHub > Settings > Environments > `prd` > Environment secrets, crear `PLATFORM_OWNER_EMAIL` con el email de MAD Cloud. Va en el entorno, no en el repositorio, y nunca como input: el registro es público.
2. **Lanzar `bootstrap-plataforma`** desde `main`, sin marcar `borrar_cuentas_antiguas`, y aprobarlo. El registro debe decir:
   - cliente MobilityForWork: ya existía, o creado; documentos completados: N;
   - tenant de acceso de MobilityForWork: creado;
   - cuenta platform_owner: creada;
   - cuentas antiguas en el nivel de proyecto: las que haya hoy (tu cuenta de MFW y la de Félix, si sigue).

   Si falla en `auth` con un permiso denegado, el `deploy` de este PR aún no ha creado la cuenta `brujula-bootstrap`.
3. **Primer acceso del propietario.** En `https://brujula-mfw.web.app/login`, con el email de MAD Cloud: pedir el enlace y abrirlo en el mismo navegador. Debe llevar a **Clientes** (`/plataforma`). Sin segundo factor en Brújula (ADR 0027, 17 dic 2026): conviene que ese buzón tenga activada la verificación en dos pasos de Google Workspace.
4. **Primer administrador de MobilityForWork.** En **Clientes**, invitar a tu email de MFW. Abrir el enlace de la invitación, aceptarla y entrar con el enlace que llega: debe llevar a **Resumen**, con «Administrador · MobilityForWork» arriba.
5. **El resto del equipo.** Desde **Configuración**, como administrador de MobilityForWork, invitar a Félix con el rol que corresponda.
6. **Borrar las cuentas antiguas.** Cuando los pasos 4 y 5 funcionen, volver a lanzar `bootstrap-plataforma` marcando `borrar_cuentas_antiguas`. Borrar no se puede deshacer. El registro debe decir que las ha borrado todas (el mismo número que en el paso 2).

### Si falla el primer acceso del propietario (break-glass)

Las salidas, de menos a más:

**A. El enlace no llega.**
- Mirar spam: lo envía el remitente por defecto de Firebase.
- Si tampoco está ahí, buscar en Cloud Logging `jsonPayload.action="acceso_no_enviado"` en el servicio `brujula-console`.
- Si aparece, Identity Platform rechazó el envío desde el servidor. Lo más probable es que la clave del navegador tenga restricción de origen y no acepte la cabecera `Referer` que envía la consola. Comprobarlo con `gcloud services api-keys describe … --format="yaml(restrictions)"` (sección anterior, paso 2).

**B. El enlace se acepta pero vuelve a pedir el email o dice que ha caducado.** Puede que la cuenta tenga un segundo factor registrado de antes de quitar TOTP (ADR 0027): Identity Platform lo exige aunque Brújula ya no lo pida. Se quita así; lo hace una persona con `gcloud`, nunca un workflow:

```bash
TOKEN=$(gcloud auth print-access-token)
H=(-H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: brujula-mfw" -H "content-type: application/json")
UID_OWNER=$(curl -s "${H[@]}" https://identitytoolkit.googleapis.com/v1/projects/brujula-mfw/accounts:lookup \
  -d "{\"email\":[\"$PLATFORM_OWNER_EMAIL\"]}" | jq -r '.users[0].localId')
curl -s "${H[@]}" https://identitytoolkit.googleapis.com/v1/projects/brujula-mfw/accounts:update \
  -d "{\"localId\":\"$UID_OWNER\",\"mfa\":{\"enrollments\":[]}}" | jq '{localId}'
```

**C. La sesión de plataforma no se abre de ninguna forma.** Volver a la versión anterior:
1. Desde `main`: `git revert -m 1 <commit de la fusión dev → main de esta versión>`.
2. Abrir un PR a `main` con la reversión, fusionarlo y lanzar `deploy`.
3. Las cuentas antiguas (`mfw_admin`) vuelven a entrar como antes. Funciona **solo mientras no se haya lanzado `bootstrap-plataforma` con `borrar_cuentas_antiguas`**: por eso ese paso va días después y solo a petición expresa.
4. Lo que dejó el bootstrap no estorba a la versión anterior, que lo ignora: el tenant de MobilityForWork, `identities` y `members`.

### Pendiente fuera de GCP

1. Firmar el encargo del tratamiento y el plan de traspaso entre MAD Cloud y MFW.
2. URL del Odoo de MFW; instalar `brujula_connector` en él y crear su clave API.
3. Contrato 7.2 y clientes OAuth de Avocat y Norte.
4. Odoo del cliente piloto. Probar primero con el tenant interno `tn_mfw-demo`, nunca con un cliente real.

## TODO(brujula)

| Pendiente | Dónde |
| --- | --- |
| Encargo del tratamiento y plan de traspaso | ADR 0008 |
| URL del Odoo de MFW (vacía: conexión desactivada) y versión | Secreto `ODOO_MFW_URL` de GitHub, ADR 0001 |
| ¿Dispara el alta `res.partner` o `sale.subscription`? | `services/orchestrator/src/partner.ts`, ADR 0002 |
| Contratos y URL reales de Avocat y Norte (vacías: provisión en reintento) | `packages/connectors/src/provisioning.ts`, `envs/prd/variables.tf`, ADR 0003 |
| Respuesta de un lote de entrega | `packages/connectors/src/delivery.ts` |
| Cuerpo del resultado que envía Norte | `services/ingress/src/notices.ts` |
| Qué hacer cuando se borra un registro en el ERP | `services/erp-connector/src/service.ts` |
| ¿Tiene API Manglai? | ADR 0004 |
| Rotación de claves por API en el Odoo del piloto | `packages/connectors/src/odoo-client.ts` |
| Países admitidos y formato de su identificador fiscal | `packages/canonical-model/src/tax-id.ts` |
| Región y modelo de Gemini | `services/pipeline/src/mapper.ts`, `envs/prd/variables.tf`, ADR 0012 |
| Buzón del equipo para las alertas (hoy, un email personal) | Secreto `ALERT_EMAIL` de GitHub |
| ¿Entra el equipo MFW con Google Workspace? | `apps/console/src/app/login/email-link-form.tsx` |
| Email que recibe las alertas | `envs/prd/variables.tf` |
| Objetivo de disponibilidad del 99,5 % | ADR 0006 |
| Acceso de MFW al repositorio | ADR 0010 |

## TODO(ds-v1)

| Pendiente | Dónde |
| --- | --- |
| Tokens definitivos | `design-system/v1/tokens.json` |
| Logo | `apps/console/src/components/brand/Logo.tsx` |
| Icono de la pestaña | `apps/console/src/app/icon.svg` |

Cómo sustituirlos: `design-system/v1/README-INSTALL.md`.
