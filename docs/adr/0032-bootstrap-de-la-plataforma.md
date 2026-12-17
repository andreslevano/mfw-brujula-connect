# ADR 0032: Alta del primer `platform_owner`

- **Estado:** Aceptado (16 dic 2026)
- **Fecha:** 16 dic 2026

## Decisión

- **Workflow manual** `bootstrap-plataforma`, con aprobación en el entorno `prd`. Es idempotente:
  - crea o encuentra en el nivel de proyecto la cuenta de `PLATFORM_OWNER_EMAIL`;
  - le pone `platform_owner`;
  - en el registro: «creada» o «ya existía».
- **El email va en un secreto del entorno**, porque los registros son públicos.
- **Permisos:** el job usa una cuenta con el rol mínimo para gestionar usuarios de Identity Platform, concedido solo a ese job.
- **Cuentas antiguas:** el mismo workflow lista, con recuentos y uid, las cuentas antiguas del nivel de proyecto. Solo las borra con `borrar_cuentas_antiguas`.
- **No hay registro web ni ruta en la consola para crear usuarios de plataforma.**

## Consecuencias

Dar de alta a otro usuario de plataforma es volver a lanzar el workflow con otro secreto, con aprobación.

## Implementación (PR 2, 16 dic 2026)

- **Hace algo más que la cuenta**, siempre de forma idempotente y en este orden:
  1. ejecuta la migración de clientes (ADR 0026);
  2. crea, o recupera por nombre, el tenant de acceso de MobilityForWork;
  3. crea o encuentra la cuenta `platform_owner`;
  4. cuenta y, con la marca, borra las cuentas antiguas.

  Hasta el 17 dic 2026 también activaba TOTP en el proyecto; se quitó con el segundo factor (ADR 0027).
- **Cuenta de servicio propia, `brujula-bootstrap`:** `roles/identityplatform.admin` (cuentas y tenants) y `roles/datastore.user` (migración e índice de identidades). Es más que «gestionar usuarios», porque crea el tenant y migra. Solo la puede usar un workflow de la rama `main`.
- **El registro solo lleva recuentos,** sin uids: bastan para decidir si borrar, y el repositorio es público.
- **Si el email del propietario ya tiene identidad de cliente o portal,** no crea nada y falla: una persona, una identidad.
