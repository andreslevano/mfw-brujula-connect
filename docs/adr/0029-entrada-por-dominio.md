# ADR 0029: Entrada automática por dominio verificado

- **Estado:** Aceptado (16 dic 2026)
- **Fecha:** 16 dic 2026
- **Modifica:** ADR 0025, que solo admitía invitaciones

## Decisión

- **Dominios:** solo los añade `platform_owner`. Cada uno se verifica con un registro TXT (`brujula-verificacion=…`) que se vuelve a comprobar cada día. Un dominio pertenece a un único cliente; un cliente puede tener varios.
- **Pedir acceso:** con un email de un dominio verificado y la entrada automática activada, el servidor crea la cuenta en el tenant del cliente, sin rol y con límite de peticiones, y se envía el enlace de acceso.
- **Rol:** se asigna `customer_viewer` al abrir la primera sesión, solo si el email está verificado y el dominio sigue verificado y activo. Nunca otro rol, nunca uno de plataforma.
- **Limpieza:** una cuenta sin email demostrado en 24 horas se borra. Una que entró por dominio y lleva 90 días sin entrar se desactiva.
- **`customer_admin`:** promueve y quita miembros, y puede desactivar la entrada automática. No puede añadir dominios.
- **Retirar un dominio o suspender al cliente** revoca las sesiones afectadas.
- **Auditoría:** cada entrada, promoción, retirada y cambio de dominio va a `audit.access_events`.
- **V1:** solo enlace de email. Google con `hd` llega después, con una función de bloqueo `beforeSignIn` que compruebe `hd` en el servidor.

## Consecuencias

- Es un alta sin invitación, pero no un registro abierto: exige un dominio verificado por DNS y la prueba del buzón.
- El riesgo que queda es el de la propia gestión de buzones del cliente: alias compartidos o buzones de antiguos empleados. Lo limitan el rol de solo lectura, las sesiones cortas y la desactivación tras 90 días sin uso.
