#!/usr/bin/env bash
# Preparación única de GCP antes del primer despliegue (GCP-SETUP.md, pasos 4 y 5).
#   scripts/bootstrap-gcp.sh <proyecto> <propietario/repositorio-de-github>
# Crea: el bucket del estado de Terraform, la cuenta de despliegue y la federación de identidades con GitHub.
# Se puede repetir: lo que ya existe se deja como está. No crea claves JSON.
set -euo pipefail

PROJECT="${1:?Uso: $0 <proyecto> <propietario/repositorio>}"
REPO="${2:?Uso: $0 <proyecto> <propietario/repositorio>}"
REGION=europe-southwest1
STATE_BUCKET="${PROJECT}-tfstate"
SA="brujula-deploy@${PROJECT}.iam.gserviceaccount.com"
POOL=github

[[ "$REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || { echo "Repositorio no válido: $REPO" >&2; exit 1; }
NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
[[ "$(gcloud billing projects describe "$PROJECT" --format='value(billingEnabled)')" == "True" ]] \
  || { echo "El proyecto no tiene facturación (plan Blaze). Actívala antes de seguir." >&2; exit 1; }

cat <<INFO
Proyecto:     $PROJECT ($NUMBER)
Repositorio:  $REPO
Se va a crear, si no existe:
  - APIs para la federación de identidades y el estado de Terraform
  - bucket gs://$STATE_BUCKET (versionado, $REGION)
  - cuenta $SA con permisos de despliegue
  - pool de identidades "$POOL", que solo admite tokens del repositorio $REPO
INFO
read -r -p "¿Continuar? (escribe sí) " ok
[[ "$ok" == "sí" || "$ok" == "si" ]] || exit 1

gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
  cloudresourcemanager.googleapis.com serviceusage.googleapis.com storage.googleapis.com --project "$PROJECT"

if ! gcloud storage buckets describe "gs://$STATE_BUCKET" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://$STATE_BUCKET" --project "$PROJECT" --location "$REGION" \
    --uniform-bucket-level-access --public-access-prevention
fi
gcloud storage buckets update "gs://$STATE_BUCKET" --versioning

if ! gcloud iam service-accounts describe "$SA" --project "$PROJECT" >/dev/null 2>&1; then
  gcloud iam service-accounts create brujula-deploy --project "$PROJECT" --display-name "Brújula: despliegue desde GitHub"
fi
# Lo que necesita Terraform para crear todo lo de infra/terraform y Firebase para reglas, índices y Hosting.
# `editor` no incluye leer ni cambiar la política IAM de topics, suscripciones y tablas: de ahí pubsub y bigquery.
for role in editor resourcemanager.projectIamAdmin iam.roleAdmin iam.serviceAccountAdmin secretmanager.admin \
  cloudkms.admin run.admin firebase.admin serviceusage.serviceUsageAdmin storage.admin pubsub.admin bigquery.admin; do
  gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:$SA" --role "roles/$role" \
    --condition None --quiet >/dev/null
done

# Agentes de servicio que Terraform necesita y que un proyecto nuevo no tiene hasta que algo los crea:
# Pub/Sub (firma los envíos push y reenvía a la DLQ) y Workflows.
gcloud services enable pubsub.googleapis.com workflows.googleapis.com cloudscheduler.googleapis.com --project "$PROJECT"
for svc in pubsub.googleapis.com workflows.googleapis.com cloudscheduler.googleapis.com; do
  gcloud beta services identity create --service "$svc" --project "$PROJECT" >/dev/null
done

if ! gcloud iam workload-identity-pools describe "$POOL" --location global --project "$PROJECT" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools create "$POOL" --location global --project "$PROJECT" --display-name "GitHub Actions"
fi
if ! gcloud iam workload-identity-pools providers describe github --location global --workload-identity-pool "$POOL" \
  --project "$PROJECT" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools providers create-oidc github --location global --workload-identity-pool "$POOL" \
    --project "$PROJECT" --issuer-uri https://token.actions.githubusercontent.com \
    --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
    --attribute-condition "assertion.repository=='$REPO'"
fi
gcloud iam service-accounts add-iam-policy-binding "$SA" --project "$PROJECT" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository/$REPO" \
  --quiet >/dev/null

cat <<FIN

Hecho. Variables para GitHub (Settings > Secrets and variables > Actions > Variables):
  GCP_PROJECT             $PROJECT
  WIF_PROVIDER            projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/providers/github
  DEPLOY_SERVICE_ACCOUNT  $SA
FIN
