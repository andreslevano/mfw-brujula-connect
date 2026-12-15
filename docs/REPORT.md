# Brújula Connect v1: informe de entrega

14 dic 2026. La v1 funciona de punta a punta en local. Quedan dos hitos parciales: **H0** (la CI no se ha ejecutado en GitHub) y **H8** (el módulo no se ha instalado en un Odoo 19). No se ha desplegado nada ni se ha tocado ningún proyecto real.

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

## Pasos manuales antes del primer despliegue

Salvo que se indique, son de `GCP-SETUP.md`.

1. Firmar el encargo del tratamiento y el plan de traspaso entre MAD Cloud y MFW.
2. Crear el proyecto y la facturación, con un presupuesto que avise al 50 %, 90 % y 100 %. Si el ID no es `brujula-prd`, cambiarlo en `.firebaserc`, en `firebase.json` y en la variable `GCP_PROJECT`.
3. Crear el bucket `brujula-tfstate-prd` con versionado.
4. Crear el repositorio de GitHub y subir `dev` y `main`. En los ajustes: entorno `prd` con revisores obligatorios y entorno `prd-plan` limitado a `main`.
5. Crear la federación de identidades para GitHub y una cuenta de despliegue, limitadas a ese repositorio. Sin claves JSON.
6. Definir en GitHub las variables `GCP_PROJECT`, `WIF_PROVIDER`, `DEPLOY_SERVICE_ACCOUNT`, `HOOKS_DOMAIN`, `CONSOLE_DOMAIN`, `ODOO_MFW_URL`, `AVOCAT_URL`, `NORTE_URL`, `FIREBASE_WEB_API_KEY` y `ALERT_EMAIL`.
7. En la consola de Firebase: añadir Firebase al proyecto, crear Firestore en `europe-southwest1`, y activar Identity Platform con varios tenants y acceso por enlace de email. Autorizar el dominio de la consola. Si se quiere cifrar Firestore con clave propia, hay que elegirlo al crear la base de datos y con la clave KMS ya creada.
8. Primera vez: desde `infra/terraform/envs/prd`, aplicar solo las API y el registro de imágenes, porque el despliegue necesita publicarlas antes: `terraform apply -target=module.apis -target=google_artifact_registry_repository.brujula`.
9. Lanzar el workflow `deploy` desde `main`, revisar el plan y aprobar.
10. Poner el valor de los cinco secretos fijos con `gcloud secrets versions add`: `odoo-mfw-webhook-hmac`, `odoo-mfw-api-key`, `oauth-client-avocat`, `oauth-client-norte` (JSON con `client_id` y `client_secret`) y `product-norte-webhook-hmac`. Su rotación es manual; la de las claves de ERP, automática.
11. DNS: `hooks.<dominio>` hacia la IP del balanceador y `connect.<dominio>` según la decisión 2.
12. Crear las cuentas del equipo MFW en Identity Platform y asignarles su rol (`role`: `mfw_admin`, `mfw_operator` o `mfw_viewer`). La consola no tiene pantalla para esto.
13. Si hay organización en GCP: prohibir las claves de cuentas de servicio y restringir el uso compartido por dominio.
14. Fuera de GCP: instalar `brujula_connector` en el Odoo de MFW y crear su clave API; acordar con Avocat y Norte el contrato 7.2 y sus clientes OAuth; preparar el Odoo del cliente piloto.
15. Probar primero con el tenant interno `tn_mfw-demo`, nunca con un cliente real.

## TODO(brujula)

| Pendiente | Dónde |
| --- | --- |
| ID real del proyecto | `.firebaserc`, `envs/prd/variables.tf`, `deploy.yml`, ADR 0008 |
| Encargo del tratamiento y plan de traspaso | ADR 0008 |
| Dominios reales de consola y webhooks | `envs/prd/variables.tf`, `apps/console/src/lib/actions.ts`, ADR 0007 |
| URL del Odoo de MFW y versión | `envs/prd/variables.tf`, ADR 0001 |
| ¿Dispara el alta `res.partner` o `sale.subscription`? | `services/orchestrator/src/partner.ts`, ADR 0002 |
| Contratos y URL reales de Avocat y Norte | `packages/connectors/src/provisioning.ts`, `envs/prd/variables.tf`, ADR 0003 |
| Respuesta de un lote de entrega | `packages/connectors/src/delivery.ts` |
| Cuerpo del resultado que envía Norte | `services/ingress/src/notices.ts` |
| Qué hacer cuando se borra un registro en el ERP | `services/erp-connector/src/service.ts` |
| ¿Tiene API Manglai? | ADR 0004 |
| Rotación de claves por API en el Odoo del piloto | `packages/connectors/src/odoo-client.ts` |
| Países admitidos y formato de su identificador fiscal | `packages/canonical-model/src/tax-id.ts` |
| Región y modelo de Gemini | `services/pipeline/src/mapper.ts`, `envs/prd/variables.tf`, ADR 0012 |
| ¿Entra el equipo MFW con Google Workspace? | `apps/console/src/app/login/email-link-form.tsx` |
| Email que recibe las alertas | `envs/prd/variables.tf` |
| Objetivo de disponibilidad del 99,5 % | ADR 0006 |
| Nombre del repositorio y acceso de MFW | ADR 0010 |

## TODO(ds-v1)

| Pendiente | Dónde |
| --- | --- |
| Tokens definitivos | `design-system/v1/tokens.json` |
| Logo | `apps/console/src/components/brand/Logo.tsx` |
| Icono de la pestaña | `apps/console/src/app/icon.svg` |

Cómo sustituirlos: `design-system/v1/README-INSTALL.md`.
