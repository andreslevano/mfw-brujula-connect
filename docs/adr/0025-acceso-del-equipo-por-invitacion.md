# ADR 0025: El equipo de MFW entra solo por invitación

- **Estado:** Aceptado
- **Fecha:** 16 dic 2026
- **Sustituye a:** el registro web con código de invitación (sin ADR), retirado el 15 dic 2026

## Contexto

La web tenía un registro en `/registro`, abierto a todo internet, con un código de 4 cifras compartido. Creaba una cuenta sin rol (`pending`) en el pool del equipo de MFW, y un admin la activaba como auditor u operador desde Configuración.

Eso contradecía la definición: no hay registro desde el navegador (sección 17, identidad) y el onboarding es con invitación de un solo uso (sección 11, regla 9). Un código compartido de 4 cifras no identifica a nadie. El riesgo real era activar por error a un desconocido. Además, cualquiera podía agotar los intentos y bloquear el registro.

El 15 dic 2026 se desactivó la versión del secreto `signup-invite-code` en producción, y desde entonces el registro responde «cerrado».

## Decisión

- **Las cuentas del equipo de MFW solo se crean por invitación.** Las del cliente las sigue creando la provisión (flujo A).
- **Quién invita:** un `mfw_admin`, desde Configuración, a un email con un rol (auditor u operador). No se puede invitar como administrador ni como cliente, ni a quien ya tiene rol.
- **El enlace:**
  - lleva un token de 256 bits en el fragmento: `/invitacion#…`;
  - sirve una vez, durante 72 horas, y se puede revocar mientras está pendiente;
  - se muestra una sola vez al admin, que lo envía. Brújula no envía emails, igual que con el enlace del portal del cliente.
- **Qué se guarda:** en `staff_invitations` el id del documento es el SHA-256 del token; el token no se guarda. El TTL borra el documento 30 días después de caducar.
- **Al aceptar:**
  - hace falta pulsar un botón, para que las previsualizaciones de enlaces no la gasten;
  - se crea la cuenta con el rol y se envía el enlace de acceso a ese email;
  - entrar exige el buzón: quien tenga el enlace de invitación sin el email no entra.
- **Una invitación nunca cambia el rol de una cuenta que ya lo tiene.** Las cuentas antiguas sin rol válido (`pending`) reciben el rol al aceptar.
- **Se retiran:**
  - el rol `pending`, la página `/pendiente`, `/api/signup` y su limitador;
  - el secreto `signup-invite-code` y la alerta `signup_limited`.
  - `/registro` redirige a «Cómo empezar» en la web.

## Consecuencias

- Las cuentas `pending` que ya existen no pueden abrir sesión. Si alguien debe tener acceso, se le invita.
- **Al desplegar, el plan destruye recursos:**
  - el secreto `signup-invite-code`, con su versión desactivada, y su permiso de lectura para la consola;
  - la métrica y la alerta `signup_limited`.

  Hay que lanzar el despliegue con `permitir_destruir`. Borrar el secreto no se puede deshacer, y ya no hace falta.
- La colección `signup_attempts` mantiene su TTL hasta que se vacíe. Se quitará después.
