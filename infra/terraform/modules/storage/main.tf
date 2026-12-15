variable "project" { type = string }
variable "region" { type = string }
variable "env" { type = string }
variable "kms_key_id" { type = string }

resource "google_storage_bucket" "payloads" {
  project                     = var.project
  name                        = "brujula-payloads-${var.env}"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  encryption { default_kms_key_name = var.kms_key_id }
  # Sin papelera: pasados 30 días el payload deja de existir (regla 11).
  soft_delete_policy { retention_duration_seconds = 0 }
  lifecycle_rule {
    condition { age = 30 }
    action { type = "Delete" }
  }
}

output "bucket" { value = google_storage_bucket.payloads.name }
