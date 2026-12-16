# ADR 0021: Conexiones configurables

- **Estado:** Aceptado
- **Fecha:** 15 dic 2026

## Contexto

Las rutas de datos estaban fijas en código:
- origen: el Odoo del cliente;
- destinos: Avocat y Norte, según lo contratado;
- campos: `DATA_CONTRACTS`;
- mappings: en `mappings/`.

MFW necesita gestionarlas desde la consola sin redesplegar. La v1.2 dejaba fuera de alcance el editor de contratos.

## Decisión

- **Sistemas** (puntos de conexión con credenciales solo en Secret Manager) y **conexiones** (un origen y N destinos por cliente), versionadas en Firestore.
- Ciclo **borrador → validada → publicada**, con rollback a la versión anterior. Solo corre lo publicado y solo `mfw_admin` publica.
- Un único modelo, leído por `orchestrator`, `erp-connector` y `pipeline` con una librería compartida (`ConfigStore`) y una caché que se invalida al publicar. Cada evento lleva `connection_id` y `config_version`, y se procesa con esa versión.
- Los tipos de conector son plugins de código. Sistemas y conexiones son datos.
- El plano de control (altas, bajas, provisión) sigue fijo.
- Todo cambio se audita en `audit.config_changes`, con el antes y el después y sin secretos.
- Los flujos actuales se migran a conexiones publicadas. Un interruptor por cliente (`legado` o `conexiones`) y una prueba de regresión garantizan el mismo comportamiento.

## Consecuencias

- La definición pasa a v1.3.
- Mientras convivan, hay dos caminos de ejecución; el `legado` se borra cuando todos los clientes hayan pasado.
- Un error de configuración puede desviar datos. Lo mitigan la validación, la simulación, la publicación solo por admin, los destinos limitados a MFW o al propio cliente, y la auditoría.

Diseño: `docs/diseno/DS-Y-CONEXIONES.md`, Parte 2.
