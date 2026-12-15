# Prompt de construcción para Claude Code — Brújula Connect v1

Desde la terminal: `cd ~/Claude\ Software\ Projects/brujula && claude` y pega el bloque.
Si la sesión se corta: `continúa con docs/PROGRESS.md`.

```
Construye Brújula Connect v1 en esta carpeta. La especificación completa está en docs/definicion/BRUJULA-DEFINICION.md (v1.1): es la fuente de verdad y manda sobre cualquier otra cosa, incluido este prompt.

Antes de escribir código, lee:
- docs/definicion/BRUJULA-DEFINICION.md, entera.
- docs/definicion/GCP-SETUP.md.
- docs/definicion/maqueta-brujula-connect.html: referencia visual y de comportamiento de la consola y el portal.
- Solo para copiar convenciones, sin modificar nada: ../avocat/CLAUDE.md, ../avocat/design-system/v4/CLAUDE-section.md, ../avocat/design-system/v4/README-INSTALL.md, ../avocat/.github/workflows/ci.yml y ../avocat/scripts/check-design-tokens.mjs.
- No abras ningún fichero .env de ningún proyecto.

Construye por hitos, en el orden de la sección 15 (H0 a H8), con la estructura de repositorio de la sección 3.3:
- Un hito no está terminado hasta que cumple su columna "Hecho cuando" y sus tests pasan. Si no puedes cumplirlo, déjalo documentado en PROGRESS.md con la causa y sigue con el siguiente si no depende de él.
- Al cerrar cada hito: npm run lint, type-check y test en verde; commit con mensaje "H<n>: <resumen>"; actualiza docs/PROGRESS.md.
- H0 incluye CLAUDE.md en español con la misma estructura que el de Avocat (ESTADO ACTUAL, PROYECTO y stack, DECISIONES CLAVE, DESIGN SYSTEM v1, ARQUITECTURA DE ARCHIVOS, MODELO DE EVENTOS, FIRESTORE SCHEMA, SEGURIDAD, VARIABLES DE ENTORNO con solo nombres, COMANDOS), README.md, .env.example sin valores y un ADR en docs/adr/ por cada fila de la sección 17.
- Design system (sección 13.2): si design-system/v1/ contiene el export de Claude Design, úsalo como fuente de verdad. Si no, crea tokens provisionales con la paleta de partida, marcados TODO(ds-v1), y un design-system/v1/README-INSTALL.md que explique cómo sustituirlos. Adapta el lint de tokens de Avocat.
- H8 (módulo Odoo) es Python, porque los módulos de Odoo lo son. El resto es TypeScript.

Reglas:
- Respeta las 12 reglas de seguridad de la sección 11 sin excepciones. Ningún secreto, clave ni token real en el repo, los tests o los logs: usa valores falsos evidentes como "test-only-secret".
- Valida con zod en todos los bordes. Todo evento lleva el sobre de la sección 6.1.
- Los productos (Avocat, Norte) se integran por el contrato de la sección 7.2; en local, con servidores falsos que lo cumplen exactamente.
- Terraform: solo fmt y validate. Nunca apply, nunca gcloud contra proyectos reales.
- Firebase: emuladores siempre con el proyecto ficticio demo-brujula (los proyectos "demo-" nunca tocan recursos reales). En .firebaserc deja el alias prd apuntando a brujula-prd con TODO(brujula) para confirmar el ID. Nunca firebase deploy.
- git init con rama dev. No configures remoto ni hagas push.
- No me hagas preguntas: si falta un dato, aplica el supuesto de la sección 17 y deja TODO(brujula) con lo que falta.
- No amplíes el alcance: lo de la sección 16 no se construye.

Al terminar, escribe docs/REPORT.md con:
- Estado de cada hito (hecho / parcial / bloqueado) y qué tests lo cubren.
- Cómo levantar el entorno local y recorrer los flujos A a E.
- La lista completa de TODO(brujula) y TODO(ds-v1).
- Los pasos manuales de GCP-SETUP.md que me tocan antes del primer despliegue.
```
