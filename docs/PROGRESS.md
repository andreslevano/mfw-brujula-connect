# Progreso de la v1

Actualizado: 14 dic 2026.

| Hito | Estado | Qué cumple | Qué falta |
| --- | --- | --- | --- |
| H0 Base | Parcial | `npm run dev` levanta todo, `lint:tokens` pasa, 20 ADR, CI escrita | La CI no se ha ejecutado en GitHub: no hay remoto. Sus pasos pasan en local, salvo la construcción de imágenes (Docker no estaba en marcha) |
| H1 Entrada segura | Hecho | Los 4 casos de firma y la publicación en el topic correcto | — |
| H2 Plano de control | Hecho | Flujos A y D; un producto caído deja `provision_parcial` y se recupera | Los YAML de Workflows no se han ejecutado en GCP; un test comprueba que llaman a los mismos pasos que la versión local |
| H3 Conector ERP | Hecho | Flujo E con 5.000 materiales; se corta y retoma desde el cursor | Probado contra el Odoo falso, no contra uno real |
| H4 Plano de datos | Hecho | Flujo B; cada regla Q01–Q09 tiene su caso | Gemini no se ha llamado nunca: en local hay un sustituto por reglas |
| H5 Retorno | Hecho | Flujo C; el eco no genera un segundo envío | — |
| H6 Consola y portal | Hecho | Todas las pantallas MVP con datos del seed; `mfw_viewer` no puede ejecutar ninguna acción | El acceso real por enlace de email no se puede probar con emuladores de punta a punta |
| H7 Infraestructura | Hecho | `fmt` y `validate` pasan; el despliegue exige aprobación | Nunca se ha hecho `plan` ni `apply` |
| H8 Módulo Odoo | **Parcial** | La firma del módulo pasa la verificación del `ingress` real; sintaxis y lógica anti-eco probadas sin Odoo | **No se ha instalado en un Odoo 19.** Docker no estaba en marcha y la instalación local de Odoo no se autorizó. El módulo lleva sus propios tests para ejecutarlos allí |

## Notas

- Los hitos se cerraron y se guardaron en git juntos, al final. Cada commit agrupa los ficheros de su hito, pero lint, tipos y tests se pasaron sobre el conjunto: los commits intermedios no son ejecutables por separado.
- El lockfile se genera con npm 11 (`npm run deps:lock`): npm 10 falla al resolver vitest 4. `npm ci` funciona con los dos.
- Los scripts ignoran `JAVA_HOME` si apunta a una carpeta que no existe, como pasa en el equipo donde se construyó.

## Plataforma multicliente

Plan en `docs/diseno/PLATAFORMA-MULTICLIENTE.md`, sección 9.

| PR | Estado | Qué cumple | Qué falta |
| --- | --- | --- | --- |
| 1. Clientes y aislamiento | Hecho | `customers` y `customer_id` en el sobre, en las siete colecciones con cliente final y en el lineage. `registerPush` comprueba la pareja en cada consumidor: la ajena se descarta con `security_event`. Ingress toma el cliente del registro, nunca del cuerpo. La consola filtra cada lectura por el cliente de la sesión, y cada acción comprueba que el id es suyo. Migración idempotente (`npm run migrate:clientes`), que el seed ya ejecuta | La migración en prd la lanza el workflow de arranque del PR 2. Hasta entonces los documentos antiguos se leen como de MobilityForWork: la consola filtra al leer, no con `where` |
| 2. Identidad y roles | Hecho | Roles `platform_*`, `customer_*` y `end_client_admin`; un rol solo vale con un token de su nivel. Tenant de Identity Platform por cliente; `identities` (un email, una identidad) y `customers/{id}/members`. Sesión comprobada contra el cliente en cada petición (tenant, suspensión), de 1 h en plataforma y 4 h en cliente. La plataforma entra con el enlace de email, sin segundo factor (decisión del 17 dic 2026, ADR 0027). `/api/acceso` decide el tenant y envía el enlace desde el servidor. Invitaciones por cliente, miembros (cambiar rol, retirar) y primer admin desde `/plataforma`. `bootstrap-plataforma` (migración, tenant de MobilityForWork, propietario y cuentas antiguas), idempotente y probado contra el emulador | `/c/{slug}` queda para el PR 3. La consola sigue filtrando al leer: pasa a `where` en el PR 3, con la migración ya hecha en prd |
| 3a. Clientes desde la plataforma | Hecho | El `platform_owner` da de alta empresas en `/plataforma` (con su tenant de acceso propio), reintenta el acceso si falló, las suspende o reactiva e invita a su primer administrador. Cada acción queda en el registro (`cliente_creado`, `cliente_suspendido`…). Slug de 18 caracteres como mucho, para que el nombre del tenant no se recorte y nunca se comparta. Quedan para después: dominios con verificación DNS (con el PR 4), lista de webhooks y `audit.access_events`. Invitaciones: el enlace se copia y lo envía quien invita (decisión del 18 dic 2026: sin emails propios). |
| 5. Modelo de configuración | Hecho | `@brujula/config` (el PR #2 cerrado, rehecho): sistemas y conexiones con versiones (borrador, validada, publicada, sustituida), validación, publicación, rollback, bloqueo optimista y auditoría en `audit.config_changes`. Todo es de un cliente (`customer_id`, y `tenant_id` si es de un cliente final), que sale de la sesión; lo de otro cliente responde como si no existiera. Los tipos de conector usan los ids del catálogo compartido; solo se publica con sistemas LIVE y visibles para ese cliente (C9). Rutas internas en el orquestador; la interfaz llega con los PR 6 y 10. |
| 6a. Credenciales y prueba de conexión | Hecho | Plugins de conector (interfaz v1) para Odoo 19, Avocat y Norte, con un test que los ata a las fichas con plugin del catálogo. Credencial de solo escritura en Secret Manager (`sys-…-credencial`, caduca a los 90 días), prueba de conexión con transporte anti-SSRF y mensajes propios (nunca la respuesta del sistema), y firma del webhook de cada origen que se enseña una vez y rota con 24 horas de solape; un job horario revoca las anteriores. Permisos del orquestador sobre Secret Manager limitados al prefijo `sys-`. Quedan para el PR 7: la ruta `/hooks/source/{id}` y la lectura y entrega por conexión publicada. |
| 10a. Sistemas desde la consola | Hecho | El administrador del cliente añade un sistema disponible desde la ficha del catálogo (`/sistemas/nuevo`), guarda la credencial en su página (`/sistemas/{id}`), que se prueba al guardarla, y puede volver a probarla. La página enseña si hay credencial, cuándo caduca y la última prueba, nunca el valor. Quedan las conexiones (destinos, objetos, mapping, simular y publicar) y la firma del webhook, que llega con su ruta en el PR 7. |
| 9a. Sistemas y Conexiones (solo lectura) | Hecho | `/sistemas`: sistemas del cliente y catálogo con estados; los productos de MobilityForWork solo los ve MobilityForWork (C9). `/conexiones`: origen y destinos de cada cliente final con su estado. Para todos los roles de cliente. Alta de sistemas, credenciales y editor, con los PR 5, 6 y 10. |
