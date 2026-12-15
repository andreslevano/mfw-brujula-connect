# ADR 0018: La consola entra por Firebase Hosting

- **Estado:** Aceptado, por revisar antes del primer despliegue
- **Fecha:** 14 dic 2026

## Contexto

La definición (3.2) sirve la consola con Hosting, que llega a Cloud Run desde internet. `GCP-SETUP.md` dice que `console` solo acepta tráfico del balanceador. Las dos cosas a la vez no son posibles.

## Decisión

Manda la definición: `console_entry = "hosting"` y Cloud Run abierto, con la sesión comprobada en cada petición. Con `load_balancer`, la consola pasa por Cloud Armor y se cierra el resto.

## Consecuencias

Con Hosting, la consola no tiene Cloud Armor delante; los webhooks sí, siempre. Cambiar de opción es una variable y un registro DNS. Conviene decidirlo antes del primer despliegue.
