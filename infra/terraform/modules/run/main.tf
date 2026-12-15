# Un servicio de Cloud Run.
variable "project" { type = string }
variable "region" { type = string }
variable "name" { type = string }
variable "image" { type = string }
variable "service_account" { type = string }
variable "ingress" { type = string }
variable "env" { type = map(string) }
variable "public" {
  type    = bool
  default = false
}
variable "invokers" {
  type    = map(string)
  default = {}
}
variable "vpc" {
  type    = object({ network = string, subnetwork = string })
  default = null
}
variable "min_instances" {
  type    = number
  default = 0
}
variable "max_instances" {
  type    = number
  default = 10
}
variable "memory" {
  type    = string
  default = "512Mi"
}
variable "cpu_always" {
  type        = bool
  default     = false
  description = "CPU también fuera de las peticiones (cargas iniciales en segundo plano)."
}
variable "health_path" {
  type    = string
  default = "/healthz"
}

resource "google_cloud_run_v2_service" "this" {
  project             = var.project
  location            = var.region
  name                = var.name
  ingress             = var.ingress
  deletion_protection = true

  template {
    service_account = var.service_account
    timeout         = "600s"
    scaling {
      min_instance_count = var.min_instances
      max_instance_count = var.max_instances
    }
    dynamic "vpc_access" {
      for_each = var.vpc == null ? [] : [var.vpc]
      content {
        egress = "ALL_TRAFFIC"
        network_interfaces {
          network    = vpc_access.value.network
          subnetwork = vpc_access.value.subnetwork
        }
      }
    }
    containers {
      image = var.image
      resources {
        limits            = { cpu = "1", memory = var.memory }
        cpu_idle          = !var.cpu_always
        startup_cpu_boost = true
      }
      dynamic "env" {
        for_each = var.env
        content {
          name  = env.key
          value = env.value
        }
      }
      startup_probe {
        http_get { path = var.health_path }
        period_seconds    = 2
        failure_threshold = 30
      }
    }
  }
}

resource "google_cloud_run_v2_service_iam_member" "invokers" {
  for_each = var.public ? { todos = "allUsers" } : { for k, email in var.invokers : k => "serviceAccount:${email}" }
  project  = var.project
  location = var.region
  name     = google_cloud_run_v2_service.this.name
  role     = "roles/run.invoker"
  member   = each.value
}

output "name" { value = google_cloud_run_v2_service.this.name }
