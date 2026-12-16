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
