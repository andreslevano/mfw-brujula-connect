# APIs de GCP-SETUP.md, más `bigquerystorage` y `sts`, que usan BigQuery y la federación de identidades.
variable "project" { type = string }

resource "google_project_service" "this" {
  for_each = toset([
    "run", "pubsub", "workflows", "workflowexecutions", "secretmanager", "firestore", "cloudkms", "bigquery",
    "storage", "cloudscheduler", "artifactregistry", "cloudbuild", "compute", "identitytoolkit", "aiplatform",
    "iamcredentials", "logging", "monitoring", "sts", "bigquerystorage",
  ])
  project            = var.project
  service            = "${each.key}.googleapis.com"
  disable_on_destroy = false
}
