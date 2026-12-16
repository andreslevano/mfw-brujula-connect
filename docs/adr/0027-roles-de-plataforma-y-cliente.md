# ADR 0027: Roles de plataforma y de cliente; MFA en la plataforma

- **Estado:** Aceptado (16 dic 2026)
- **Fecha:** 16 dic 2026

## Decisión

- **Plataforma:** `platform_owner` y `platform_support` (solo lectura, se construye después).
  - Ven a todos los clientes.
  - Nunca ven credenciales, payloads ni datos sin enmascarar (ADR 0031).
  - TOTP obligatorio: sin segundo factor no hay sesión.
- **Cliente:** `customer_admin`, `customer_operator` y `customer_viewer`, siempre limitados a su cliente.
- **Portal del cliente final:** `end_client_admin` (antes `client_admin`).
- **Conversión de los roles actuales:**
  - `mfw_admin` → `customer_admin`;
  - `mfw_operator` → `customer_operator`;
  - `mfw_viewer` → `customer_viewer`.

  Los tres, dentro de MobilityForWork.
- **Rol y cliente salen solo del token.** El servidor comprueba en cada petición:
  - que el cliente del claim corresponde al tenant de Identity Platform del token;
  - que el cliente no está suspendido.
- **Sesión:** 1 hora en plataforma y 4 horas en cliente, con revocación comprobada en cada petición.

## Consecuencias

- La regla 6 de seguridad cambia: `customer_admin` ve sin enmascarar solo lo suyo.
- Falta comprobar que el enlace de email admite TOTP como segundo factor (C12). Si no, la plataforma entra con Google Workspace y TOTP.

## Implementación (PR 2, 16 dic 2026)

- **Prueba C12:** el emulador de Auth no admite TOTP (la configuración del proyecto responde 404 y el alta del factor pide un teléfono). La documentación de Identity Platform admite MFA con todos los proveedores salvo teléfono, anónimo y Game Center, así que el enlace de email vale como primer factor. Se prueba con tokens simulados (`tests/unit/admission.test.ts`) y queda pendiente una comprobación en prd: el primer acceso del `platform_owner`.
- **Dónde se exige TOTP:** al abrir la sesión (`openSession`), con el claim `firebase.sign_in_second_factor` del ID token. La cookie solo la emite ese paso. En local no se exige, porque el emulador no lo admite.
- **Primera entrada sin TOTP:** la consola responde `segundo_factor` y el navegador registra el factor (clave para la app de autenticación). Después hay que volver a entrar con el enlace y el código.
- **Los roles antiguos no se convierten en el token:** una cuenta con `mfw_*` o `client_admin` deja de entrar. Las personas vuelven por invitación en el tenant de su cliente (ADR 0028).
