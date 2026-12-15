# Topics separados de sus suscripciones: los permisos necesitan los topics, y las suscripciones, las cuentas.
# topics.json es la misma tabla que SUBSCRIPTIONS en packages/shared/src/topics.ts (hay un test que las compara).
variable "project" { type = string }

locals { topics = jsondecode(file("${path.module}/topics.json")) }

resource "google_pubsub_topic" "this" {
  for_each = local.topics
  project  = var.project
  name     = each.key
}

resource "google_pubsub_topic" "dlq" {
  for_each = local.topics
  project  = var.project
  name     = "${each.key}-dlq"
}

output "names" { value = { for k, t in google_pubsub_topic.this : k => t.name } }
output "dlqs" { value = { for k, t in google_pubsub_topic.dlq : k => t.name } }
