# ADR 0024: Alcance de los destinos de datos

- **Estado:** Aceptado
- **Fecha:** 15 dic 2026

## Contexto

Sur, WM Suite y Manglai no tienen API de datos. Hoy solo se provisionan, y Manglai lo hace con tareas manuales.

## Decisión

- **Destinos de datos en la v1:** Avocat y Norte, con el contrato 7.2, y el **webhook genérico firmado** con HMAC.
- **Sur, WM Suite y Manglai: solo provisión.** Siguen en el catálogo con ese estado, visible en la interfaz, pero no se pueden elegir como destino; lo impiden la validación y el servidor. No se construye un destino de tareas manuales.
- **Si alguno expone un endpoint,** se conecta con el webhook genérico, sin tipo nuevo.
- **El webhook genérico** solo lo crea `mfw_admin` y solo hacia dominios de una lista permitida, vacía por defecto. Sale por la IP fija de salida, con la protección SSRF de `safe-fetch`.

## Consecuencias

El webhook genérico es la única vía por la que los datos pueden salir a un sistema que no es de MFW, así que se audita y se limita a la lista de dominios.
