variable "project" { type = string }
variable "region" { type = string }

resource "google_kms_key_ring" "brujula" {
  project  = var.project
  name     = "brujula"
  location = var.region
}

resource "google_kms_crypto_key" "data" {
  name            = "data"
  key_ring        = google_kms_key_ring.brujula.id
  rotation_period = "31536000s" # anual
  lifecycle { prevent_destroy = true }
}

data "google_storage_project_service_account" "gcs" { project = var.project }
data "google_bigquery_default_service_account" "bq" { project = var.project }

resource "google_kms_crypto_key_iam_member" "agents" {
  for_each = {
    storage  = data.google_storage_project_service_account.gcs.email_address
    bigquery = data.google_bigquery_default_service_account.bq.email
  }
  crypto_key_id = google_kms_crypto_key.data.id
  role          = "roles/cloudkms.cryptoKeyEncrypterDecrypter"
  member        = "serviceAccount:${each.value}"
}

output "key_id" {
  value      = google_kms_crypto_key.data.id
  depends_on = [google_kms_crypto_key_iam_member.agents]
}
