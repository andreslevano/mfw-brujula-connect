variable "project" { type = string }
variable "project_number" { type = string }
variable "topics" { type = map(string) }
variable "dlqs" { type = map(string) }
variable "service_urls" { type = map(string) }
variable "push_service_account" { type = string }
# Quien recoge las DLQ para la pantalla de entregas fallidas (el pipeline).
variable "dlq_reader" { type = string }

locals {
  topics = jsondecode(file("${path.module}/../pubsub-topics/topics.json"))
  agent  = "serviceAccount:service-${var.project_number}@gcp-sa-pubsub.iam.gserviceaccount.com"
}

# Sin suscripción, los mensajes de la DLQ se perderían. Aquí esperan 14 días a que alguien los revise.
resource "google_pubsub_subscription" "dlq" {
  for_each                   = local.topics
  project                    = var.project
  name                       = "${each.key}-dlq-sub"
  topic                      = "projects/${var.project}/topics/${var.dlqs[each.key]}"
  message_retention_duration = "1209600s"
  expiration_policy { ttl = "" }
}

resource "google_pubsub_subscription_iam_member" "dlq_reader" {
  for_each     = local.topics
  project      = var.project
  subscription = google_pubsub_subscription.dlq[each.key].name
  role         = "roles/pubsub.subscriber"
  member       = "serviceAccount:${var.dlq_reader}"
}

resource "google_pubsub_subscription" "push" {
  for_each                   = local.topics
  project                    = var.project
  name                       = "${each.key}-${each.value.service}"
  topic                      = "projects/${var.project}/topics/${var.topics[each.key]}"
  enable_message_ordering    = true
  ack_deadline_seconds       = 600
  message_retention_duration = "604800s"
  expiration_policy { ttl = "" }

  push_config {
    push_endpoint = "${var.service_urls[each.value.service]}${each.value.path}"
    oidc_token {
      service_account_email = var.push_service_account
      audience              = var.service_urls[each.value.service]
    }
  }
  retry_policy {
    minimum_backoff = "10s"
    maximum_backoff = "600s"
  }
  dead_letter_policy {
    dead_letter_topic     = "projects/${var.project}/topics/${var.dlqs[each.key]}"
    max_delivery_attempts = 10
  }
}

# El agente de Pub/Sub necesita publicar en la DLQ y confirmar en la suscripción de origen.
resource "google_pubsub_topic_iam_member" "dlq_publisher" {
  for_each = local.topics
  project  = var.project
  topic    = var.dlqs[each.key]
  role     = "roles/pubsub.publisher"
  member   = local.agent
}

resource "google_pubsub_subscription_iam_member" "dlq_subscriber" {
  for_each     = local.topics
  project      = var.project
  subscription = google_pubsub_subscription.push[each.key].name
  role         = "roles/pubsub.subscriber"
  member       = local.agent
}
