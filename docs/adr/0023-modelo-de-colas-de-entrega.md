# ADR 0023: Modelo de colas de entrega

- **Estado:** Aceptado
- **Fecha:** 15 dic 2026

## Contexto

El `pipeline` entregaba a todos los productos dentro del mismo mensaje. Si uno fallaba, Pub/Sub repetía el mensaje entero. Con N destinos configurables hace falta que un destino caído no frene a los demás.

## Decisión

- **Un topic de entrega compartido**, `data.delivery`, con un mensaje por destino. Lleva los atributos `tenant_id`, `connection_id`, `target_id` y `config_version`.
- **Una DLQ compartida**, `data.delivery-dlq`, que se alcanza tras 10 intentos.
- **No se crean suscripciones por destino** en ejecución: Terraform no puede ser dueño de recursos creados en ejecución, y los permisos IAM tendrían que ser dinámicos.
- **Condiciones:**
  - **Disyuntor por destino**, con estado compartido en Firestore. Tras 5 fallos seguidos se abre 5 minutos y los mensajes de ese destino se aparcan.
  - **Orden por (destino, clave de objeto):** la clave de orden es `{target_id}:{objeto}:{clave}`.
  - **Métricas y alertas por destino:** métricas de log con la etiqueta `target_id`. Hay alertas cuando se abre el disyuntor y cuando la DLQ de un destino tiene mensajes durante 15 min.
  - **Reenvío de la DLQ filtrable por destino:** una suscripción de extracción alimenta la "Cola de fallidos" de la consola. Allí se filtra por cliente, conexión y destino, y se reenvía lo seleccionado, con auditoría.

## Consecuencias

- Un destino lento comparte el topic con los demás, pero solo frena sus propias claves de orden.
- El disyuntor y el aparcado evitan que un destino caído llene la DLQ.
- El topic y su DLQ los crea Terraform al desplegar.
