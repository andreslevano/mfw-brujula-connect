# ADR 0019: `ingress` hace algo más que publicar

- **Estado:** Aceptado
- **Fecha:** 14 dic 2026

## Contexto

`GCP-SETUP.md` le da solo permiso de publicación, pero tiene que verificar firmas, detectar nonces repetidos y registrar eventos de seguridad.

## Decisión

Se añaden Firestore, la lectura de los secretos de firma (por nombre), escritura en el bucket de payloads y la inserción en el lineage.

## Consecuencias

Los permisos de Firestore son por proyecto: no se pueden limitar a una colección.
