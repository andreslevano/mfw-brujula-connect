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

## Entrada por dominio

1. **Plataforma → Dominios → Añadir un dominio:** el dominio de correo de la empresa, como `empresa.com`. Un dominio solo puede ser de un cliente y nunca uno de correo gratuito.
2. **El cliente crea el registro TXT** en ese dominio con el valor que enseña la tabla (`brujula-verificacion=…`). No es secreto.
3. **Verificar.** Los cambios de DNS pueden tardar unas horas; si aún no está, se vuelve a intentar más tarde.
4. **El administrador del cliente activa la entrada automática** en Usuarios. Desde entonces, quien tenga email de ese dominio pide acceso en la página de acceso y entra como Auditor al abrir el enlace. Después se le cambia el rol como a cualquiera.

Lo que pasa solo, cada hora (job `dominios`):
- **Comprobación diaria del TXT** de cada dominio verificado. Si ha desaparecido, la entrada por ese dominio se suspende y salta la alerta `domain_suspended`. Quien ya entró conserva su acceso; para reanudarla, la plataforma vuelve a verificar.
- **Barrido:** las cuentas creadas por dominio que en 24 horas no han abierto sesión se borran y su email queda libre.

**Retirar un dominio** corta al momento el acceso de quienes entraron por él. Quedan en «Sin acceso» en Usuarios hasta que un administrador del cliente les devuelva el acceso, con el rol que elija, o se lo retire del todo.

**Primer despliegue:** crea la métrica `brujula/domain_suspended` y su alerta. Si el apply falla con `Cannot find metric(s)`, es la carrera descrita arriba: se vuelve a lanzar pasados 10 minutos.

## Acotar el rol IAM de la consola (ADR 0033)

Va en dos despliegues.

1. **Primero,** el papel `brujulaConsoleIdentity` junto a los amplios. El plan añade el papel y su asignación, y no cambia nada más.
2. **Después,** un PR cambia el `default` de `console_identity_narrow` a `true` en `infra/terraform/envs/prd/variables.tf`. El plan quita `firebaseauth.admin` e `identityplatform.admin` a la consola. Tras el apply, espera unos minutos, porque IAM tarda en propagarse, y comprueba en prd:
   - **entrar** como propietario: abre la sesión y lee la cuenta;
   - **Plataforma → Equipo:** añadir y retirar a alguien de soporte crea, actualiza y borra una cuenta del nivel de proyecto;
   - **invitar** a alguien en Usuarios de un cliente y abrir la invitación: crea la cuenta en el tenant y abre la sesión;
   - **cambiar su rol y retirarlo:** actualiza y revoca en el tenant.

   Si algo da «insufficient-permission», vuelve a poner `false` y despliega. Anota qué llamada falló para añadir su permiso.
