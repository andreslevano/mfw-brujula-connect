variable "project" { type = string }
variable "region" { type = string }
variable "service_urls" { type = map(string) }
variable "service_account" { type = string }

locals {
  # La conciliación de las 03:00 es fase 2 (definición, sección 16): no se crea.
  jobs = {
    "reintentar-altas"     = { service = "orchestrator", path = "/jobs/retry-provisioning", schedule = "*/5 * * * *" }
    "limpieza"             = { service = "orchestrator", path = "/jobs/cleanup", schedule = "30 3 * * *" }
    "firmas-caducadas"     = { service = "orchestrator", path = "/jobs/expire-webhook-secrets", schedule = "15 * * * *" }
    "reintentar-aparcados" = { service = "pipeline", path = "/jobs/retry-parked", schedule = "*/5 * * * *" }
    "recoger-fallidos"     = { service = "pipeline", path = "/jobs/collect-failed", schedule = "*/5 * * * *" }
    "dominios"             = { service = "orchestrator", path = "/jobs/domains", schedule = "15 * * * *" }
    "rotar-claves-erp"     = { service = "erp-connector", path = "/jobs/rotate-keys", schedule = "0 4 * * *" }
    "retomar-cargas"       = { service = "erp-connector", path = "/jobs/resume-loads", schedule = "*/5 * * * *" }
  }
}

resource "google_cloud_scheduler_job" "this" {
  for_each         = local.jobs
  project          = var.project
  region           = var.region
  name             = each.key
  schedule         = each.value.schedule
  time_zone        = "Europe/Madrid"
  attempt_deadline = "600s"
  retry_config { retry_count = 2 }
  http_target {
    http_method = "POST"
    uri         = "${var.service_urls[each.value.service]}${each.value.path}"
    headers     = { "content-type" = "application/json" }
    body        = base64encode("{}")
    oidc_token {
      service_account_email = var.service_account
      audience              = var.service_urls[each.value.service]
    }
  }
}
