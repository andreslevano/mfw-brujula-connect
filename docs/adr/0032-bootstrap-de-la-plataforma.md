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
