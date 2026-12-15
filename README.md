# Brújula Connect

Hub de integración de MobilityForWork. Conecta el ERP de cada cliente (Odoo) con las soluciones que tiene contratadas: da de alta y de baja los accesos, valida los datos maestros, entrega a cada producto solo lo que le corresponde y devuelve los resultados al ERP. Todo queda trazado.

La especificación es [docs/definicion/BRUJULA-DEFINICION.md](docs/definicion/BRUJULA-DEFINICION.md).

## Empezar

Hace falta Node 20 o posterior, Java 11 o posterior y nada más. No se necesita cuenta de Google ni ningún `.env`.

```bash
npm ci
npm run dev
```

Abre http://127.0.0.1:3000 y elige con qué usuario de ejemplo entrar. Hay tres clientes ya cargados, con algunos errores a propósito.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Emuladores, servidores falsos, servicios, consola y datos de ejemplo |
| `npm run dev:check` | Lo mismo, pero comprueba que todo responde y termina |
| `npm test` | Tests unitarios |
| `npm run test:integration` | Flujos A a E contra los emuladores (no puede haber un `npm run dev` abierto) |
| `npm run lint`, `lint:tokens`, `type-check` | Comprobaciones estáticas |
| `npm run verify` | Todo lo anterior y el build |

## Dónde está cada cosa

- `services/`: `ingress` (webhooks firmados), `orchestrator` (altas y bajas), `pipeline` (datos) y `erp-connector` (Odoo).
- `apps/console/`: consola de MFW y portal del cliente.
- `packages/`: piezas comunes, modelo canónico y adaptadores.
- `integrations/odoo/brujula_connector/`: módulo de Odoo 19.
- `infra/terraform/` y `workflows/`: infraestructura de prd.
- `docs/`: [estado de la v1](docs/REPORT.md), [progreso](docs/PROGRESS.md) y [decisiones](docs/adr/README.md).
