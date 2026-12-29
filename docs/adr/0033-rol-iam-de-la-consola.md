# ADR 0033: Rol IAM propio para la consola

- **Estado:** Aceptado (29 dic 2026)
- **Fecha:** 29 dic 2026

## Contexto

La consola tenía `roles/firebaseauth.admin` y `roles/identityplatform.admin`. Este último se añadió porque `firebaseauth.admin` no alcanzaba a los tenants (ADR 0028). Los dos permiten mucho más de lo que usa la consola: borrar tenants, cambiar la configuración de Identity Platform y gestionar su IAM.

## Decisión

- **Papel propio `brujulaConsoleIdentity`.** Lleva solo lo que llama la consola:
  - **cuentas,** en el nivel de proyecto y en cada tenant: `firebaseauth.users.create`, `.get`, `.update`, `.delete` y `.createSession`;
  - **tenants,** para el alta de clientes: `identitytoolkit.tenants.create`, `.get` y `.list`.
- **El enlace de acceso** va por la API key pública (`accounts:sendOobCode`) y no necesita IAM.
- **En dos despliegues,** porque el emulador no aplica IAM y no se puede probar antes de prd:
  1. el papel propio junto a los amplios: no cambia nada y comprueba los nombres de permiso;
  2. `console_identity_narrow = true` quita los amplios, y se comprueba en prd. Si algo falla, volver a `false` los devuelve.

## Consecuencias

- Si la consola necesita otra llamada de Identity Platform, hay que añadir su permiso aquí.
- El orquestador y el bootstrap siguen con `identityplatform.admin`: crean tenants y cuentas en flujos que no son de la consola.
