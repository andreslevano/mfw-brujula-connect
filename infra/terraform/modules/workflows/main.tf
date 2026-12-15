variable "project" { type = string }
variable "region" { type = string }
variable "service_account" { type = string }
variable "orchestrator_url" { type = string }

resource "google_workflows_workflow" "this" {
  for_each            = toset(["alta-cliente", "baja-cliente"])
  project             = var.project
  region              = var.region
  name                = each.key
  service_account     = var.service_account
  source_contents     = file("${path.module}/../../../../workflows/${each.key}.yaml")
  user_env_vars       = { ORCHESTRATOR_URL = var.orchestrator_url }
  deletion_protection = false
}
