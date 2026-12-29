variable "project" { type = string }
variable "region" { type = string }
variable "kms_key_id" { type = string }

resource "google_bigquery_dataset" "audit" {
  project    = var.project
  dataset_id = "audit"
  location   = var.region
  default_encryption_configuration { kms_key_name = var.kms_key_id }
}

# Columnas de `lineageRowSchema` (packages/shared/src/lineage.ts); hay un test que las compara.
resource "google_bigquery_table" "lineage" {
  project             = var.project
  dataset_id          = google_bigquery_dataset.audit.dataset_id
  table_id            = "lineage"
  deletion_protection = true
  # Explícita: la tabla hereda la clave del dataset y, si no se declara, cada plan la reemplazaría.
  encryption_configuration { kms_key_name = var.kms_key_id }
  clustering = ["tenant_id", "action", "trace_id"]
  time_partitioning {
    type          = "DAY"
    field         = "ts"
    expiration_ms = 157766400000 # 5 años
  }
  schema = file("${path.module}/lineage.schema.json")
}

# Cambios de configuración de sistemas y conexiones (ADR 0021). Columnas de `configChangeSchema`
# (packages/config/src/audit.ts); hay un test que las compara. Solo inserción, como el lineage.
resource "google_bigquery_table" "config_changes" {
  project             = var.project
  dataset_id          = google_bigquery_dataset.audit.dataset_id
  table_id            = "config_changes"
  deletion_protection = true
  encryption_configuration { kms_key_name = var.kms_key_id }
  clustering = ["customer_id", "tenant_id", "object_id"]
  time_partitioning {
    type          = "DAY"
    field         = "ts"
    expiration_ms = 157766400000 # 5 años
  }
  schema = file("${path.module}/config_changes.schema.json")
}

# Accesos de la plataforma (diseño §7, plan PR 11): cada vista de plataforma deja su evento. Columnas de
# `accessEventSchema` (packages/shared/src/access-events.ts); hay un test que las compara. Solo inserción.
resource "google_bigquery_table" "access_events" {
  project             = var.project
  dataset_id          = google_bigquery_dataset.audit.dataset_id
  table_id            = "access_events"
  deletion_protection = true
  encryption_configuration { kms_key_name = var.kms_key_id }
  clustering = ["customer_id", "actor_uid"]
  time_partitioning {
    type          = "DAY"
    field         = "ts"
    expiration_ms = 157766400000 # 5 años
  }
  schema = file("${path.module}/access_events.schema.json")
}

output "dataset_id" { value = google_bigquery_dataset.audit.dataset_id }
output "table_id" { value = google_bigquery_table.lineage.table_id }
output "config_table_id" { value = google_bigquery_table.config_changes.table_id }
output "access_table_id" { value = google_bigquery_table.access_events.table_id }
