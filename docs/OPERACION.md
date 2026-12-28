# Operación

## Desplegar

1. Lo aprobado llega a `main` con una PR de versión desde `dev`. `main` es la única rama que despliega.
2. El workflow `deploy` se lanza a mano sobre `main`. Construye las imágenes, hace el plan de Terraform y se para antes de aplicar.
3. El registro del plan solo enseña los recuentos (`Plan: N para añadir, N para cambiar, N para destruir`) y la huella del plan. Nunca el plan entero, correos, URL de Odoo ni nombres de máquinas internas.
4. Quien aprueba compara recuentos y huella con lo que esperaba la versión, y aprueba en GitHub: *Review deployments* → `prd` → *Approve and deploy*.
5. Después: `Apply complete!` en el registro, `/api/healthz` responde 200 y una página de la consola sin sesión redirige al acceso.

## Cuando el apply falla

- **Política de alerta recién creada con `Cannot find metric(s)`.** Una métrica de logs nueva tarda hasta 10 minutos en estar disponible para Monitoring, y la política que la usa puede crearse antes. Lo que ya se creó se queda; el resto de cambios del plan no se aplica. Se arregla volviendo a lanzar el despliegue pasados 10 minutos: el plan nuevo solo trae lo que falta (pasó el 18 dic 2026, con `brujula/entregas`).
- **Cualquier otro error.** No se vuelve a lanzar sin entender el error. El plan siguiente dice qué falta; se aprueba solo si cuadra.

## Pasar un cliente final de la v1 a una conexión

En su ficha, pestaña *Conexión ERP*, tarjeta *Ruta de los datos*:

1. *Preparar la conexión equivalente*: crea en borrador la conexión que hace lo mismo que la v1 (Avocat y Norte, si están contratados, con su contrato entero, sin filtros y con el mapping de campos propios ya aprobado). Antes hay que tener Avocat y Norte en *Sistemas*.
2. Validar y publicar la conexión.
3. *Comprobar paridad*: lee hasta 20 registros por objeto con la conexión ERP de la v1, los pasa por las dos rutas y compara qué saldría hacia cada producto. Solo enseña nombres de campo.
4. *Usar esta conexión*: solo se puede con paridad comprobada para la versión publicada. Desde ese momento, los datos maestros y la carga inicial se entregan según la conexión. Los resultados que vuelven al ERP no cambian.
5. *Volver a la v1*: siempre se puede, sin comprobaciones.

Una versión nueva de la conexión se aplica en cuanto se publica, aunque el cliente final ya vaya por ella: para cambiar algo con red, se vuelve a comprobar la paridad antes de publicar.
