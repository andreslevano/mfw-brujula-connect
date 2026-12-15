# ADR 0007: Dominios de la consola y de los webhooks

- **Estado:** Aceptada
- **Fecha:** 14 dic 2026 (confirmada el 15 dic 2026)

## Contexto

La consola y los webhooks necesitan un dominio propio con certificado gestionado.

## Decisión

- Consola y portal: `connect-brujula.madcloudconsulting.com`, como dominio personalizado de Firebase Hosting (ADR 0018).
- Webhooks: `hooks-brujula.madcloudconsulting.com`, con un registro A hacia el balanceador con Cloud Armor.

Son los valores por defecto de `hooks_domain` y `console_domain` en `envs/prd/variables.tf`, y las variables `HOOKS_DOMAIN` y `CONSOLE_DOMAIN` de GitHub.

## Consecuencias

- Los registros DNS se crean después del primer `apply` (`docs/REPORT.md`).
- Cambiar el dominio de los webhooks crea un certificado nuevo y obliga a cambiar la URL en cada Odoo conectado.
