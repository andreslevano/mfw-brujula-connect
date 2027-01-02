# ADR 0033: Rol IAM propio para la consola

- **Estado:** Paso 1 en prd; paso 2 revertido (2 ene 2027)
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

## Resultado en prd (2 ene 2027)

- **Con solo el papel propio,** funcionaron las cuentas del nivel de proyecto: entrar y Equipo, que añade y retira soporte.
- **Falló aceptar una invitación:** la consola crea la cuenta dentro del tenant del cliente y recibió un error del servidor.
- **Se revirtió** (`console_identity_narrow = false`, #46): la consola vuelve a tener los papeles amplios y todo funciona. El papel propio sigue creado, sin efecto.
- **Siguiente:** sacar de los registros de la consola el permiso denegado (mensaje «no se pudo aceptar la invitación»), añadirlo a `brujulaConsoleIdentity` y repetir el paso 2 con la misma comprobación.
