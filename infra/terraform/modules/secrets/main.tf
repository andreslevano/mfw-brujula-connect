# Solo los contenedores: los valores los pone una persona con `gcloud secrets versions add`. Nunca pasan por Terraform.
variable "project" { type = string }
variable "region" { type = string }

resource "google_secret_manager_secret" "fixed" {
  for_each = toset([
    "odoo-mfw-webhook-hmac", "odoo-mfw-api-key", "oauth-client-avocat", "oauth-client-norte", "product-norte-webhook-hmac",
    "signup-invite-code",
  ])
  project   = var.project
  secret_id = each.key
  replication {
    user_managed {
      replicas { location = var.region }
    }
  }
}

output "ids" { value = { for k, s in google_secret_manager_secret.fixed : k => s.secret_id } }
