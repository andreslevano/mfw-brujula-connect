# Decisiones

Los ADR 0001 a 0011 corresponden a las filas de la sección 17 de la definición. El resto son decisiones técnicas tomadas al construir la v1.

- [0001: Odoo 19 con JSON-2](0001-odoo-19.md) — Supuesto: pendiente de confirmar
- [0002: El alta la disparan campos de `res.partner`](0002-disparador-del-alta.md) — Supuesto: pendiente de confirmar
- [0003: Avocat y Norte se integran por el contrato 7.2](0003-contrato-de-productos.md) — Supuesto: pendiente de confirmar
- [0004: Manglai, Sur y WM Suite se gestionan con tareas manuales](0004-productos-asistidos.md) — Supuesto: pendiente de confirmar
- [0005: Un producto caído no bloquea el alta](0005-alta-parcial.md) — Aceptado
- [0006: Objetivo de 99,5 % en ingress](0006-disponibilidad.md) — Supuesto: pendiente de confirmar
- [0007: Dominios de la consola y de los webhooks](0007-dominios.md) — Aceptada
- [0008: Un solo proyecto, `brujula-mfw`](0008-proyecto-unico.md) — Supuesto: pendiente de confirmar
- [0009: Solo local y prd](0009-entornos.md) — Supuesto: pendiente de confirmar
- [0010: Repositorio junto a los demás de MAD Cloud](0010-repositorio.md) — Supuesto: pendiente de confirmar
- [0011: Tokens provisionales](0011-design-system.md) — Supuesto: pendiente de confirmar
- [0012: Gemini fuera de Madrid](0012-region.md) — Supuesto: pendiente de confirmar
- [0013: `tenant_id` provisional en el alta](0013-tenant-provisional.md) — Aceptado
- [0014: Transiciones añadidas a la provisión](0014-maquina-de-estados.md) — Aceptado
- [0015: Dos cambios en el mismo segundo](0015-empate-de-version.md) — Aceptado
- [0016: Las correcciones no las propone la IA](0016-correcciones-locales.md) — Aceptado
- [0017: Colecciones de Firestore que no están en 8.1](0017-colecciones-tecnicas.md) — Aceptado
- [0018: La consola entra por Firebase Hosting](0018-entrada-de-la-consola.md) — Aceptado, por revisar antes del primer despliegue
- [0019: `ingress` hace algo más que publicar](0019-permisos-de-ingress.md) — Aceptado
- [0020: Next.js 14](0020-next-14.md) — Aceptado, con riesgo
- [0021: Conexiones configurables](0021-conexiones-configurables.md) — Aceptado
- [0022: El design system sale del export de Claude Design](0022-design-system-claude-design.md) — Aceptado
- [0023: Modelo de colas de entrega](0023-modelo-de-colas-de-entrega.md) — Aceptado
- [0024: Alcance de los destinos de datos](0024-alcance-de-los-destinos.md) — Aceptado
- [0025: El equipo de MFW entra solo por invitación](0025-acceso-del-equipo-por-invitacion.md) — Aceptado
- [0026: Brújula es una plataforma multicliente de MAD Cloud](0026-plataforma-multicliente.md) — Aceptado
- [0027: Roles de plataforma y de cliente; MFA en la plataforma](0027-roles-de-plataforma-y-cliente.md) — Aceptado
- [0028: Un tenant de Identity Platform por cliente](0028-identity-platform-por-cliente.md) — Aceptado
- [0029: Entrada automática por dominio verificado](0029-entrada-por-dominio.md) — Aceptado
- [0030: Catálogo de sistemas con estados](0030-catalogo-con-estados.md) — Aceptado
- [0031: Qué ve la plataforma de cada cliente](0031-acceso-de-la-plataforma.md) — Aceptado
- [0032: Alta del primer platform_owner](0032-bootstrap-de-la-plataforma.md) — Aceptado
- [0033: Rol IAM propio para la consola](0033-rol-iam-de-la-consola.md) — Paso 2 revertido
