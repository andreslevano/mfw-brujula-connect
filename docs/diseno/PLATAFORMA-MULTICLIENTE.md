# Diseño: Brújula como plataforma multicliente de MAD Cloud

- **Estado:** aprobado el 16 dic 2026. Se aplican los valores por defecto de C1–C22; implementación en el orden del §9.
- **Fecha:** 16 dic 2026.
- **Sustituye:**
  - la Parte 2 (en lo que toca a dueños y permisos) y la Parte 3 (plan por PRs) de `DS-Y-CONEXIONES.md`;
  - la ADR 0024 en parte y la ADR 0025 en parte.
  - La Parte 1 (design system) sigue vigente.
- **Definición:** v1.4. **ADRs:** 0026 a 0032.

Este documento revisa todo el sistema contra el modelo nuevo: definición, ADRs, datos, roles, identidad, APIs, consola, el PR #2 y los PRs 5 a 10 del plan anterior. Empieza por lo que choca (§1), porque varias decisiones dependen de ello.

---

## 1. Lo que choca con la definición, la seguridad o el código

Cada punto lleva la propuesta por defecto que usa este diseño. Los marcados ⚠️ necesitan tu decisión antes del PR indicado; los marcados 🔒 son de seguridad.

| # | Choque | Dónde | Propuesta por defecto | Antes de |
| --- | --- | --- | --- | --- |
| C1 ⚠️ | **Propiedad.** La definición dice que el producto es de MFW, que el código «es propiedad de MFW» y que hay un plan de traspaso del proyecto y del repositorio a MFW. El modelo nuevo hace de Brújula una plataforma de MAD Cloud con MFW como primer cliente. | §1, §17 (proyecto, repositorio) | Se cambia en la definición, pero es un tema contractual: hace falta el acuerdo escrito MAD Cloud–MFW (propiedad, licencia de uso y encargo de tratamiento como plataforma multicliente) antes de dar de alta a un segundo cliente. | Segundo cliente |
| C2 ⚠️ | **Marca.** El lockup del export dice «BRÚJULA · MOBILITY FOR WORK» y la web se presenta como «hub de integración de MobilityForWork». Una plataforma de MAD Cloud para varios clientes no puede llevar la marca de un cliente. | Design system (ADR 0022), web | La consola de cada cliente puede seguir con la marca de Brújula. Hace falta un lockup de plataforma sin «Mobility for Work» (pedirlo a diseño) y el texto de la web reescrito. Mientras tanto no cambia nada visible. | Segundo cliente |
| C3 | **Multioperador.** «No es una plataforma multioperador» y «multioperador» figura en lo que queda fuera de alcance. | §1, §16 | Se quita: ahora lo es (ADR 0026). | — |
| C4 🔒 ⚠️ | **Registro.** La entrada por dominio es un alta sin invitación. Contradice «sin registro desde el navegador» (§17) y la ADR 0025, que acaba de entrar en `main`. | §17, ADR 0025 | Se mantiene sin registro en Identity Platform (el registro sigue desactivado en todos los tenants). La cuenta la crea el servidor solo para un dominio verificado por DNS y con la entrada automática activada, sin rol hasta que el email se demuestra (§4.4). La ADR 0029 sustituye a la 0025 en ese punto. | PR 4 |
| C5 🔒 | **Cuarentena y payloads.** `platform_owner` ve la cuarentena «pero nunca payloads». La cuarentena guarda el payload y la consola enseña sus valores (enmascarados). | §3.1, §8.1 | La plataforma ve de la cuarentena solo metadatos: regla, causa, objeto, hash de la clave, fechas y recuentos. Nunca valores, nunca `payload_ref`. | PR 3 |
| C6 🔒 | **Enmascarado.** «Salvo para `mfw_admin`»: el rol desaparece. | §11.6 | `customer_admin` ve sin enmascarar solo los datos de su cliente. Ningún rol de plataforma ve datos sin enmascarar. | PR 2 |
| C7 ⚠️ | **Odoo 16–19 por JSON-2.** El API JSON-2 es nuevo en Odoo 19. Odoo 16, 17 y 18 solo tienen XML-RPC y JSON-RPC, y el módulo `brujula_connector` es para 19. En Odoo Online, además, el API externo solo existe en el plan Custom. | §7.3, ADR 0001 | Odoo 19 en LIVE. Odoo 16–18 en PLANNED, que necesita adaptador JSON-RPC y módulo adaptado a esas versiones. | PR 6 |
| C8 ⚠️ | **«Origen: Odoo (MFW)».** Hoy los datos maestros no salen de Odoo MFW: salen del Odoo de cada cliente final de MFW (`/hooks/erp/{tenantId}`). Odoo MFW solo manda el plano de control (quién es cliente y qué contrata). | §4.A–B | MFW tiene un sistema «Odoo MFW» (control, flujos A y D) y, por cliente final, su Odoo como origen de datos. Las conexiones de MFW salen de una plantilla que se aplica a cada cliente final: su Odoo → Avocat, Norte, Sur y Manglai. | PR 8 |
| C9 🔒 | **Productos de MFW como destino de otros clientes.** Avocat, Norte, Sur, WM Suite y Manglai usan credenciales de MFW. Si otro cliente los añade, entregaría datos con la cuenta de MFW. | ADR 0024, §17 (sistemas de producto) | Las entradas de catálogo de los productos MFW solo son visibles para el cliente MobilityForWork (campo `available_to`). | PR 6 |
| C10 🔒 | **Webhook genérico.** Hoy solo lo crea `mfw_admin` y solo hacia dominios de una lista permitida. Con el modelo nuevo lo crea cada `customer_admin`. | §17 | Lista de dominios permitidos por cliente, que solo edita `platform_owner`, como los dominios de email. Siempre https, con la protección SSRF del PR 5 anterior. | PR 6 |
| C11 ⚠️ | **Caducidad de 90 días en credenciales que no generamos.** Las claves de ERP las rota Brújula; las de terceros (un OAuth de Salesforce, por ejemplo) solo las puede cambiar el cliente. | §11.7 | Aviso a los 80 y a los 85 días. A los 90, el sistema pasa a «credencial caducada» y sus conexiones se pausan: los eventos se aparcan, no se pierden, hasta que se sustituya. | PR 6 |
| C12 ⚠️ | **TOTP con enlace de email.** La documentación de Identity Platform admite MFA con todos los proveedores salvo teléfono, anónimo y Game Center, pero solo documenta ejemplos con email y contraseña. No sé si el emulador admite TOTP. | §17 (identidad) | Prueba técnica al empezar el PR 2: enlace de email y TOTP en el emulador. Si el emulador no lo admite: tests con tokens simulados y una comprobación tuya en prd. Si el enlace de email no admite TOTP, el plan B es entrar con Google Workspace de MAD Cloud y TOTP. | PR 2 |
| C13 ⚠️ | **Google con dominio alojado (`hd`).** El token de Firebase no trae `hd`: el servidor no puede comprobarlo solo con él. | — | V1: entrada por dominio solo con enlace de email, porque basta con demostrar el buzón. Google con `hd` después, con una función de bloqueo `beforeSignIn` en Cloud Run que compruebe `hd` contra los dominios verificados. | PR 4b |
| C14 🔒 ⚠️ | **Bootstrap del `platform_owner`.** El repositorio es público y sus registros también: el email no puede ir en un input del workflow. Además, la cuenta de despliegue no tiene hoy permiso para gestionar usuarios de Identity Platform. | Rules, IAM | Workflow `bootstrap-plataforma` con aprobación en el entorno `prd`. El email va en un secreto del entorno, `PLATFORM_OWNER_EMAIL`, y el registro solo dice «creada» o «ya existía». Lo ejecuta un job con el rol mínimo `roles/firebaseauth.admin`, concedido solo a la cuenta de ese job. | PR 2 |
| C15 ⚠️ | **Cuentas que ya existen en el nivel de proyecto.** tu cuenta de MFW (hoy `mfw_admin`) y la de Félix (`pending`) están en el nivel de proyecto, que pasa a ser solo de plataforma. Una cuenta no se mueve entre tenants. | — | Se crean de nuevo en el tenant de MFW por invitación. Las del nivel de proyecto se borran después, con un paso del bootstrap que primero lista y solo borra con confirmación explícita. Borrar no se puede deshacer. | Despliegue de PR 2 |
| C16 ⚠️ | **Invitaciones a otros dominios.** «Otros dominios: solo por invitación», pero no dice quién puede invitar fuera del dominio. | — | `customer_admin` puede invitar a cualquier email (consultores, por ejemplo), y queda auditado. `platform_owner` puede restringirlo por cliente a «solo dominios verificados». | PR 2 |
| C17 🔒 | **Baja en el dominio.** Si MFW borra un buzón, la cuenta de Brújula sigue viva hasta que caduca la sesión; si se retira un dominio, los que entraron por él siguen dentro. | — | Sesiones de 4 horas en clientes y de 1 hora en plataforma, comprobadas en cada petición. Retirar un dominio o suspender a un cliente revoca sus sesiones. Una cuenta que entró por dominio y lleva 90 días sin entrar se desactiva. | PR 4 |
| C18 | **Un solo proyecto para todos los clientes.** El aislamiento depende del código (filtros por cliente), no de proyectos ni claves separadas. Hay una sola clave KMS. | ADR 0008 | Se acepta para la v1, con un test de aislamiento en cada salto. CMEK por cliente y cuotas por cliente, más adelante (ADR 0026). | — |
| C19 | **WM Suite no aparece entre los destinos de MFW** en el punto 5. | — | Se incluye como WAITING_API, igual que Sur y Manglai, porque MFW la contrata hoy en el flujo A. Si no la quieres, se quita de la plantilla. | PR 8 |
| C20 ⚠️ | **Lo que puede hacer `platform_owner` dentro de un cliente.** «Lo ve todo», pero no dice si puede actuar. | — | Solo lectura sobre los datos y la configuración de los clientes. Gestiona solo el ciclo del cliente: alta, suspensión, dominios y primer admin. Sin suplantación. | PR 3 |
| C21 | **Origen REST / CSV-SFTP genérico.** No dices su estado. | — | PLANNED. Solo el destino REST/webhook genérico es LIVE. | PR 6 |
| C22 | **Logos de sistemas de terceros** (SAP, Salesforce…): son marcas registradas y no están en el set del export. | ADR 0022 | Hasta tener los recursos y el visto bueno legal, la tarjeta lleva un monograma con las iniciales y la categoría. Se piden a diseño. | PR 9 |

---

## 2. Vocabulario

El cambio más delicado es de nombres: «tenant» ya significa dos cosas.

| Término | Qué es | Id | Antes |
| --- | --- | --- | --- |
| **Cliente** (`customer`) | Empresa que contrata la plataforma: MFW es el primero | `cus_{slug}`, p. ej. `cus_mobilityforwork` | No existía |
| **Cliente final** (`tenant`) | Subnivel dentro de un cliente: para MFW, cada uno de sus clientes. Un cliente sin clientes finales tiene uno, `principal` | `tn_{slug}`, como hoy | «Cliente» o «tenant» |
| **Tenant de Identity Platform** | Pool de usuarios: uno por cliente y otro por portal de cliente final | `idp_tenant_id` | Solo los de clientes finales |

`tenant_id` conserva su significado en el sobre, Firestore, el lineage y el código, y se le añade `customer_id`. Renombrar `tenant_id` tocaría todos los mensajes, colecciones y columnas sin ganar nada.

---

## 3. Roles y permisos

### 3.1 Roles

| Rol | Nivel de Identity Platform | Alcance | Puede |
| --- | --- | --- | --- |
| `platform_owner` | Proyecto | Todos los clientes | Ciclo del cliente: alta, suspender, dominios, lista de webhooks, primer admin. Ver de todos los clientes sistemas, conexiones, versiones, estado por destino, ejecuciones, errores, metadatos de cuarentena y auditoría. **Nunca** credenciales ni payloads ni datos sin enmascarar. Cada vista de datos de un cliente queda auditada. TOTP obligatorio. |
| `platform_support` | Proyecto | Todos los clientes | Lo mismo que `platform_owner`, en solo lectura y sin ciclo del cliente. Se define ahora y se construye después. |
| `customer_admin` | Tenant del cliente | Su cliente | Sistemas, credenciales, conexiones, publicar y rollback, usuarios (invitar, promover, quitar) y activar o desactivar la entrada por dominio. Ve sus datos sin enmascarar. En MFW, además: reproceso en lote y rotación de claves de ERP de sus clientes finales. |
| `customer_operator` | Tenant del cliente | Su cliente | Activar y desactivar destinos, reintentar, reprocesar cuarentena, cerrar tareas y aprobar mappings. En MFW: reintentar altas y probar ERP. |
| `customer_viewer` | Tenant del cliente | Su cliente | Solo lectura, enmascarada. Es el rol de quien entra por dominio. |
| `end_client_admin` | Tenant del portal del cliente final | Su cliente final | El portal de hoy (`client_admin`): conexión ERP, calidad y revocar. |

**Conversión de los roles actuales:**
- `mfw_admin` → `customer_admin` de MobilityForWork;
- `mfw_operator` → `customer_operator`;
- `mfw_viewer` → `customer_viewer`;
- `client_admin` → `end_client_admin`.

### 3.2 Reglas

- **El rol y el cliente salen solo del token**, nunca del cuerpo, la URL ni el formulario. El servidor vuelve a comprobar en cada petición:
  - que el `customer_id` del claim corresponde al tenant de Identity Platform del token (`customers/{id}.idp_tenant_id`);
  - que el cliente no está suspendido.
- **Un rol de plataforma con un token de un tenant de cliente se rechaza**, y al revés también.
- **Un email, una identidad**, en un único tenant. Índice `identities/{sha256(email)}` → nivel y cliente. No se invita ni se une por dominio a un email que ya tiene identidad en otro sitio. Tus dos emails son dos identidades distintas, como pides.
- **La entrada por dominio nunca da roles de plataforma ni nada distinto de `customer_viewer`.**

---

## 4. Identidad y tenancy

### 4.1 Tenants de Identity Platform

| Nivel | Quién | Entrada | Registro |
| --- | --- | --- | --- |
| Proyecto | Solo `platform_*` | Enlace de email + TOTP obligatorio | Desactivado |
| Un tenant por cliente | `customer_*` | Enlace de email (Google con `hd` más adelante, C13) | Desactivado; las cuentas las crea el servidor (invitación o dominio) |
| Un tenant por portal de cliente final | `end_client_admin` | Como hoy | Desactivado; las crea la provisión |

Crear un cliente crea su tenant en la misma llamada que hoy usa la provisión (`services/orchestrator/src/identity.ts`): registro desactivado, borrado desactivado, solo enlace de email.

### 4.2 Acceso a la consola

- **`/acceso`** con el email:
  - si hay cuenta, o si el dominio admite la entrada automática, se envía el enlace al tenant que corresponde;
  - la respuesta es siempre la misma («si tu email tiene acceso, recibirás un enlace»), para no revelar qué dominios son clientes.
- **Cada cliente tiene además su URL** `/c/{slug}`, como hoy el portal con `?cliente=`.
- **Sesiones:**
  - 1 hora en plataforma y 4 en cliente;
  - comprobación de revocación y de cuenta desactivada en cada petición, como hoy;
  - desactivar una cuenta corta el acceso en la siguiente petición.

### 4.3 Invitaciones (ADR 0025, generalizada)

- Las emiten `platform_owner`, solo para el primer `customer_admin` de un cliente, y `customer_admin`, para su cliente.
- Mismo mecanismo que hoy: token de un solo uso, 72 horas, solo su hash en Firestore, aceptar con un botón y enlace de acceso al email.
- La colección pasa a `customers/{id}/invitations`.

### 4.4 Entrada por dominio

1. `platform_owner` añade un dominio al cliente. Brújula genera un valor no secreto, `brujula-verificacion=…`, que el cliente pone como registro TXT en el dominio.
2. «Verificar» consulta el DNS. El dominio queda verificado si encuentra el valor exacto.
   - Un dominio pertenece a un único cliente.
   - Se vuelve a comprobar cada día. Si el TXT desaparece, la entrada automática de ese dominio se suspende y se avisa.
3. Alguien con email de un dominio verificado, y con la entrada automática activada en su cliente, pide acceso en `/acceso`:
   - el servidor crea la cuenta en el tenant del cliente, sin rol, con límite de peticiones;
   - el navegador envía el enlace de acceso.
4. Al abrir la primera sesión, el servidor exige:
   - `email_verified` (lo da el propio enlace);
   - que el dominio siga verificado;
   - que la entrada automática siga activa.

   Si se cumple todo, asigna `customer_viewer` y lo audita. Si no, no hay sesión.
5. Una cuenta que no demuestra el email en 24 horas se borra.
6. `customer_admin` puede desactivar la entrada automática de su cliente y promover o quitar a quien entró, pero no puede añadir dominios.
7. Retirar un dominio revoca las sesiones de quienes entraron por él. Sus cuentas pasan a «sin acceso» hasta que un admin decida.

### 4.5 MFA de plataforma

- TOTP activado en el nivel de proyecto.
- La sesión de un rol de plataforma exige que el token traiga `sign_in_second_factor = totp`. Si la cuenta aún no tiene TOTP, solo puede ver la pantalla de registro del segundo factor.
- Pendiente de la prueba de C12.

### 4.6 Bootstrap del `platform_owner`

- **Workflow manual** `bootstrap-plataforma`, con aprobación en el entorno `prd`. Es idempotente:
  1. crea o encuentra en el nivel de proyecto la cuenta de `PLATFORM_OWNER_EMAIL` (secreto del entorno);
  2. le pone `platform_owner`;
  3. en el registro: «creada» o «ya existía».
- **Mismo workflow, segundo paso:**
  - lista, sin emails (solo recuentos y uid), las cuentas del nivel de proyecto con roles antiguos;
  - solo las borra si se lanza con `borrar_cuentas_antiguas` (C15).
- Documentado en `REPORT.md`. Ningún registro web.

---

## 5. Datos

### 5.1 Firestore (nuevo o cambiado)

```
customers/{cus}                    name, slug, status (activo|suspendido), idp_tenant_id, auto_join, invite_scope,
                                   webhook_domains[], created_at, created_by
customers/{cus}/domains/{domain}   status (pendiente|verificado|suspendido), txt_value, verified_at, last_check_at
customers/{cus}/invitations/{h}    como staff_invitations (ADR 0025), más customer_id
customers/{cus}/members/{uid}      role, via (invitacion|dominio|bootstrap), domain, joined_at, last_seen_at
identities/{sha256(email)}         level (plataforma|cliente|portal), customer_id
tenants/{tn}                       + customer_id
catalog/{type}                     name, category, roles[], status (LIVE|PLANNED|WAITING_API), plugin_version,
                                   objects, logo, available_to[] (vacío = todos)
systems/{sys}                      owner → { customer_id, tenant_id|null }
connections/{con}                  + customer_id (y tenant_id si es de un cliente final)
quarantine, parked, tasks, mappings, record_state, writeback_state    + customer_id
```

Los miembros se guardan en Firestore además de en los claims, para listar, auditar y desactivar sin recorrer Identity Platform.

### 5.2 Sobre, topics y lineage

- **El sobre** lleva `customer_id`, obligatorio.
- **Ingress** deduce `customer_id` y `tenant_id` del sistema o del tenant registrado, nunca del cuerpo.
- **En cada salto** se comprueba la pareja `(customer_id, tenant_id)` contra `tenants/{tn}.customer_id`. Si no coincide: rechazo, cuarentena y evento de seguridad, como hoy con `tenant_id`.
- **Los topics** se comparten entre clientes. El disyuntor por destino (ADR 0023) evita que un cliente frene a otro en la entrega.
- **`audit.lineage`** gana la columna `customer_id`. Las filas antiguas quedan con `null`, que se lee como MobilityForWork.
- **Tabla nueva `audit.access_events`**, de solo inserción:
  - columnas: `ts`, actor (uid, rol, nivel), acción, `customer_id`, `tenant_id`, tipo y id del objeto, y hash de la IP;
  - recoge: cada vista de un rol de plataforma sobre datos de un cliente, entradas por dominio, invitaciones, promociones, retiradas, dominios, suspensiones y bootstrap.

### 5.3 Migración de lo que hay

- Script idempotente:
  - crea `cus_mobilityforwork` y su tenant de Identity Platform;
  - pone `customer_id` a todos los documentos de MFW;
  - registra los sistemas de MFW: Odoo MFW, el Odoo de cada cliente final y los productos.
- Las conexiones publicadas de MFW salen de la plantilla del §6.4, detrás del interruptor por cliente final y de la prueba de paridad que ya estaba prevista.

---

## 6. Catálogo, sistemas y conexiones

### 6.1 Catálogo

- **El código** tiene la interfaz del plugin, versionada. Hay un plugin por tipo en `packages/connectors/plugins/{type}`.
- **Firestore** tiene la ficha de cada tipo (`catalog/{type}`), que alimenta las tarjetas de la consola. Un script la sincroniza desde el código.
- **Una ficha solo puede estar en LIVE si existe su plugin.** Hay un test que lo comprueba.
- Añadir un sistema es añadir un plugin y su ficha. La consola no cambia.

| Papel | Sistema | Estado |
| --- | --- | --- |
| Origen | Odoo 19 (JSON-2) | LIVE |
| Origen | Odoo 16–18 | PLANNED (C7) |
| Origen | SAP S/4HANA (Cloud y on-premise, OData/eventos), SAP ECC, Oracle NetSuite, Oracle Fusion Cloud ERP, Dynamics 365 Business Central, Dynamics 365 F&O, Sage, Infor, REST / CSV-SFTP genérico | PLANNED |
| Destino de MFW (solo cliente MFW, C9) | Avocat, Norte | LIVE |
| Destino de MFW (solo cliente MFW, C9) | Sur, Manglai, WM Suite | WAITING_API (provisión en el flujo A, como hoy) |
| Destino de mercado | Salesforce, HubSpot, Dynamics 365, SAP S/4HANA, Oracle NetSuite, Shopify, SAP Ariba, Snowflake, BigQuery, osapiens | PLANNED |
| Destino | REST/webhook genérico firmado con HMAC | LIVE |

**Reglas de estado:**
- Solo se publica una conexión cuyo origen y destinos activos estén todos en LIVE.
- PLANNED y WAITING_API se pueden añadir a un borrador para dejar constancia de la intención. Llevan un aviso visible y la validación da `sistema_no_disponible` como error de publicación, no de guardado.

### 6.2 Recorrido del `customer_admin`

1. **Sistemas:** añadir un origen desde el catálogo.
2. **Credenciales:** solo se escriben, nunca se muestran. Van a Secret Manager (`sys-{id}-…`) con caducidad de 90 días (C11).
3. **Probar la conexión.**
4. **Añadir destinos.**
5. **Crear la conexión:** un origen y N destinos, con los objetos y el disparador.
6. **Por destino:**
   - objetos y filtros;
   - mapping asistido por IA con muestras enmascaradas por `maskSample` (ADR 0016: solo propone);
   - contrato de datos.
7. **Validar.**
8. **Simular:** ejecuta el pipeline con muestras, sin enviar nada.
9. **Publicar.**
10. **Seguir:** estado por destino, cuarentena y fallidos.
11. **Nueva versión o rollback.**

### 6.3 Secreto del webhook de Odoo

- **Al dar de alta un origen Odoo**, Brújula genera el secreto HMAC (`sys-{id}-webhook-hmac`) y la URL `POST /hooks/source/{systemId}`. Los enseña una sola vez al `customer_admin`, para pegarlos en el módulo `brujula_connector`, como hoy con el ERP.
- **Rotar** genera uno nuevo, que también se enseña una vez. Los dos valen durante 24 horas; después, el viejo se revoca.
- **La ruta antigua** `/hooks/erp/{tenantId}` sigue para MFW hasta que cada cliente final pase a su sistema.

### 6.4 MobilityForWork como primer cliente

- **Cliente:** «MobilityForWork» (`cus_mobilityforwork`).
- **Sistemas:**
  - Odoo MFW, como origen de control para los flujos A y D;
  - el Odoo de cada cliente final, como origen de datos;
  - Avocat y Norte (LIVE);
  - Sur, Manglai y WM Suite (WAITING_API).
- **Plantilla de conexión «cliente final MFW»:** Odoo del cliente final → Avocat y Norte con los contratos de §9.1; Sur, Manglai y WM Suite en borrador.
  - Se aplica en el alta (flujo A).
  - Se activa cliente final a cliente final, tras la prueba de paridad.
- **Primer `customer_admin`:** tu cuenta de MFW, invitada por el `platform_owner`. Los emails reales no se escriben en el repositorio, que es público. Félix, después, también como `customer_admin`.

---

## 7. Consola

| Área | Quién | Pantallas |
| --- | --- | --- |
| `/plataforma` | `platform_*` | Clientes (lista, alta, suspender, dominios con verificación DNS, lista de webhooks, invitar al primer admin); Conexiones de todos los clientes, con filtros por cliente, origen, destino y estado; Salud (errores, DLQ, cuarentena por cliente, credenciales a punto de caducar); Auditoría de accesos. Todo de solo lectura sobre los datos del cliente y auditado. |
| Consola del cliente | `customer_*` | Resumen, Sistemas (tarjetas del catálogo), Conexiones (editor y estado), Flujos, Cuarentena, Fallidos, Usuarios (miembros, invitar, promover, quitar, entrada automática) y Auditoría. Las pantallas propias de MFW (clientes finales, provisión, tareas) salen solo si el cliente tiene la capacidad de provisión. |
| Portal del cliente final | `end_client_admin` | Igual que hoy. |

La cabecera muestra siempre el nombre del cliente. La plataforma lleva un aviso fijo: «vista de plataforma: queda registrada».

---

## 8. Qué pasa con el PR #2 y con lo hecho

- **PR #2 (modelo de configuración):** se reaprovecha el ciclo de vida, la validación, el `rev`, el `config_epoch`, el lector de lo publicado y la auditoría. Cambia:
  - el dueño pasa a `customer_id` + `tenant_id`;
  - el catálogo va a Firestore con estados;
  - la publicación solo admite LIVE;
  - los permisos pasan a los roles de cliente;
  - las rutas internas comprueban el cliente de la sesión;
  - `config_changes` gana `customer_id`.

  Se rehace sobre los PRs 1 y 2 nuevos; el #2 actual se cierra sin fusionar.
- **ADR 0024:** sigue valiendo para la provisión (Sur, WM Suite y Manglai sin datos). Sus entradas de catálogo pasan a WAITING_API.
- **ADR 0025:** el mecanismo de invitación se conserva y se generaliza. La 0029 añade la entrada por dominio.
- **Design system:** sin cambios, salvo el lockup de plataforma (C2).

---

## 9. Plan por PRs (sustituye a la Parte 3 de `DS-Y-CONEXIONES.md`)

Cada PR sale de `dev`, pasa `npm run verify` y se revisa antes de fusionarse. Nada se despliega sin tu aprobación.

| PR | Contenido | Hecho cuando |
| --- | --- | --- |
| **0. Diseño** (#1) | Este documento, definición v1.4, ADRs 0026–0032 | Aprobado por ti, con C1–C22 decididos |
| **DS 2 y DS 3** | Componentes y pantallas del design system, como estaba previsto | Sin cambios respecto al plan anterior |
| **1. Clientes y aislamiento** | `customers`, `customer_id` en el sobre, en todas las colecciones y en el lineage; comprobación de la pareja en cada salto; script de migración de MFW | Test de aislamiento entre dos clientes en ingress, erp-connector, pipeline y consola; migración idempotente; flujos A a E sin cambios |
| **2. Identidad y roles** | Roles nuevos y permisos; tenant de Identity Platform por cliente; `identities`; sesión con comprobación de cliente; TOTP de plataforma; invitaciones por cliente; `bootstrap-plataforma` | Prueba de C12 hecha; token de cliente con rol de plataforma rechazado; viewer sin acciones; plataforma sin TOTP sin sesión; bootstrap idempotente probado en local |
| **3. Plataforma** | `/plataforma`: clientes, dominios y verificación DNS, primer admin, listas de webhooks; `audit.access_events` | Cada vista de plataforma deja su evento; la plataforma no ve payloads, credenciales ni valores de cuarentena; DNS simulado en tests |
| **4. Entrada por dominio** | `/acceso`, entrada automática, barrido de 24 h, pantalla Usuarios, revocación al retirar un dominio | Los tests que pides: dominio ajeno rechazado, email sin verificar rechazado, rol = `customer_viewer`, nunca rol de plataforma, acceso entre clientes denegado; más la respuesta idéntica de `/acceso` |
| 4b. Google con `hd` | Función de bloqueo `beforeSignIn` | `hd` ajeno o ausente rechazado (después, C13) |
| **5. Modelo de configuración** | El #2 rehecho (§8) | Tests del #2 más publicación solo con LIVE y cliente de la sesión |
| **6. Catálogo y plugins** | Interfaz versionada; catálogo completo con estados; plugins LIVE (Odoo 19, Avocat, Norte, webhook genérico); credenciales con caducidad y pausa; probar conexión; secreto de webhook de origen y rotación con solape; `/hooks/source/{id}` | Ficha LIVE sin plugin = test rojo; productos MFW invisibles para otro cliente; SSRF y lista de dominios; ninguna credencial en logs ni respuestas |
| **7. Runtime** | El PR 6 anterior (`data.delivery`, disyuntor, versión fijada), con `customer_id` | Un destino caído no frena a otro, ni un cliente a otro |
| **8. MFW como primer cliente** | Plantilla, semilla, interruptor por cliente final, paridad | Prueba de paridad en B, C y E; semilla idempotente |
| **9. Consola del cliente** | Sistemas con tarjetas, conexiones, estado por destino, usuarios | Permisos por rol; capturas; aviso visible en PLANNED y WAITING_API |
| **10. Editor** | Pasos, mapping con IA enmascarado, filtros, contrato, validar, simular, publicar, versiones y rollback | Test de extremo a extremo |
| **11. Plataforma global** | Conexiones de todos los clientes con filtros, salud y errores entre clientes | Vistas auditadas; filtros probados con dos clientes |
| **12. Historial y documentación** | Historial y auditoría desde BigQuery, `REPORT.md` y `CLAUDE.md`; `platform_support` | Docs al día |

**Orden:** 1 → 2 → 3 → 4 en serie (cada uno usa el anterior). 5 → 6 → 7 → 8 pueden empezar tras el 2. 9 → 10 → 11 → 12 al final. DS 2 y DS 3, en paralelo.

**Despliegues propuestos:**
1. **Tras 1 a 3:**
   - bootstrap de tu cuenta de plataforma;
   - alta de MobilityForWork;
   - invitación a tu cuenta de MFW como `customer_admin`.
2. **Tras el 4:**
   - dominios de MFW y entrada automática;
   - invitación a Félix como `customer_admin`;
   - borrado de las cuentas antiguas del nivel de proyecto (C15).
3. **Tras el 8:** paso de los clientes finales a conexiones, uno a uno.

**Irreversibles al desplegar:**
- las tablas `audit.access_events` y `audit.config_changes`;
- la columna `customer_id` del lineage;
- el tenant de Identity Platform de MFW: se puede borrar, pero con sus cuentas;
- el borrado de cuentas antiguas.
