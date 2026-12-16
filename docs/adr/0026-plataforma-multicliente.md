# ADR 0026: Brújula es una plataforma multicliente de MAD Cloud

- **Estado:** Aceptado (16 dic 2026)
- **Fecha:** 16 dic 2026
- **Diseño:** `docs/diseno/PLATAFORMA-MULTICLIENTE.md`

## Contexto

Hasta la v1.3, Brújula era el hub de MFW, operado por MAD Cloud y sin otros clientes («no es multioperador»). MAD Cloud quiere ofrecer la plataforma a varias empresas, con MFW como primera.

## Decisión

- **Dos niveles:**
  - **cliente** (`customer_id`, `cus_…`): la empresa que contrata;
  - **cliente final** (`tenant_id`, `tn_…`, como hoy): subnivel dentro de un cliente. Un cliente sin clientes finales tiene uno, `principal`.
- **`customer_id` es obligatorio** en el sobre, en Firestore y en el lineage. La pareja `(customer_id, tenant_id)` se comprueba en cada salto contra el registro, nunca contra lo que diga el mensaje.
- **Un solo proyecto de GCP** (ADR 0008) y topics compartidos. El aislamiento entre clientes es lógico y está probado en cada salto. El disyuntor por destino (ADR 0023) evita que un cliente frene a otro.
- **El plano de control propio de MFW** (flujos A y D, provisión en sus productos) se queda como capacidad del cliente MobilityForWork.

## Consecuencias

- La definición pasa a la v1.4.
- Antes del segundo cliente hacen falta:
  - el acuerdo MAD Cloud–MFW sobre propiedad y tratamiento (C1);
  - un lockup de plataforma sin la marca de MFW (C2).
- CMEK por cliente y cuotas por cliente quedan para más adelante.
