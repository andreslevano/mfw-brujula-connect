# ADR 0030: Catálogo de sistemas con estados

- **Estado:** Aceptado (16 dic 2026)
- **Fecha:** 16 dic 2026
- **Modifica:** ADR 0024, en el catálogo; la provisión no cambia

## Decisión

- **Dónde vive cada cosa:**
  - el código tiene un plugin versionado por tipo;
  - Firestore tiene la ficha (`catalog/{type}`: nombre, categoría, papeles, estado, versión, objetos, logo, `available_to`), sincronizada desde el código.
- **Estados:** LIVE, PLANNED y WAITING_API.
  - Solo LIVE se publica.
  - Los otros dos se pueden añadir a un borrador, con aviso.
  - Un test impide una ficha LIVE sin plugin.
- **LIVE en la v1:** Odoo 19, Avocat, Norte y el webhook genérico firmado.
- **WAITING_API:** Sur, Manglai y WM Suite.
- **PLANNED:** Odoo 16–18 (no tienen JSON-2), los ERP y destinos de mercado de la lista y el origen REST / CSV-SFTP genérico.
- **Productos de MFW:** visibles solo para el cliente MobilityForWork, porque usan sus credenciales.
- **Webhook genérico:** solo hacia los dominios que `platform_owner` permite a cada cliente.
- **Credenciales:** las que no genera Brújula avisan a los 80 y 85 días. A los 90 pausan sus conexiones, aparcando los eventos, hasta que se sustituyan.

## Consecuencias

Añadir un sistema es un plugin y una ficha: la consola no cambia.
