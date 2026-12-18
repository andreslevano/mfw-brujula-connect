# ADR 0028: Un tenant de Identity Platform por cliente

- **Estado:** Aceptado (16 dic 2026)
- **Fecha:** 16 dic 2026

## Decisión

- **Nivel de proyecto:** solo usuarios de plataforma.
- **Un tenant por cliente:** para los usuarios de ese cliente.
- **Un tenant por portal de cliente final:** se mantiene como hoy.
- **Registro y borrado desactivados en todos.** Las cuentas las crea el servidor:
  - por invitación (ADR 0025, generalizada a `customers/{id}/invitations`);
  - por dominio verificado (ADR 0029);
  - por bootstrap (ADR 0032).
- **Un email, una identidad, en un único tenant:** índice `identities/{sha256(email)}`. No se crea una identidad para un email que ya tiene otra.
- **Acceso:**
  - `/acceso`, con la misma respuesta haya cuenta o no;
  - además, una URL por cliente, `/c/{slug}`.

## Consecuencias

- Las cuentas actuales del nivel de proyecto que no son de plataforma se recrean en el tenant de MobilityForWork. Después se borran, con confirmación explícita.

## Nota (18 dic 2026): permiso de la consola sobre los tenants

- **Síntoma en prd:** la primera invitación a un cliente fallaba con `auth/insufficient-permission`. La consola crea las cuentas en el tenant del cliente, y `roles/firebaseauth.admin` no alcanza a los tenants.
- **Arreglo:** la cuenta de servicio de la consola recibe también `roles/identityplatform.admin`, el papel que ya tienen el orquestador y el bootstrap.
- **Pendiente:** el emulador no comprueba IAM, así que esto solo se ve en prd. Cuando se pueda, cambiarlo por un rol propio limitado a las cuentas de los tenants: hace falta que la cuenta de despliegue pueda crear roles.
