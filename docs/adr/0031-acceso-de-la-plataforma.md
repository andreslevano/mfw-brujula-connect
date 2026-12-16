# ADR 0031: Qué ve la plataforma de cada cliente

- **Estado:** Aceptado (16 dic 2026)
- **Fecha:** 16 dic 2026

## Decisión

- **Puede ver** de cada cliente: sistemas, conexiones, versiones, estado por destino, ejecuciones, errores, auditoría y, de la cuarentena, solo metadatos (regla, causa, objeto, hash de la clave, fechas y recuentos).
- **Nunca ve:**
  - credenciales: se escriben y no se leen;
  - payloads: ni Cloud Storage, ni `payload_ref`, ni valores de cuarentena; los datos solo le llegan desde el lineage de BigQuery, que no los contiene;
  - datos sin enmascarar.
- **Solo lectura:** sobre los datos y la configuración del cliente. Lo único que gestiona es el ciclo del cliente (alta, suspensión, dominios, lista de webhooks, primer admin). Sin suplantación.
- **Auditoría:** cada vista de datos de un cliente deja un evento en `audit.access_events`, tabla de solo inserción. La consola lo avisa en pantalla.

## Consecuencias

Un problema de un cliente que no se pueda diagnosticar con metadatos lo resuelve un usuario del propio cliente.
