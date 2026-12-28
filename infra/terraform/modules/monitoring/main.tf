variable "project" { type = string }
variable "alert_email" { type = string }

locals {
  # Etiquetas `AlertLabel` de packages/shared/src/domain.ts (hay un test que las compara).
  alerts = {
    provision_failed     = "Un alta lleva 24 h fallando"
    revoke_overdue       = "Una baja supera los 15 minutos"
    parked_expired       = "Un documento aparcado ha caducado"
    erp_key_expiring     = "Una clave de ERP caduca en menos de 10 días"
    erp_connection_error = "El ERP de un cliente no responde"
    security_event       = "Evento de seguridad"
    breaker_open         = "Un destino falla: disyuntor abierto"
    failed_messages      = "Hay entregas fallidas por revisar"
    domain_suspended     = "El TXT de un dominio verificado ha desaparecido"
  }
}

resource "google_monitoring_notification_channel" "email" {
  project      = var.project
  display_name = "Equipo Brújula"
  type         = "email"
  labels       = { email_address = var.alert_email }
}

resource "google_logging_metric" "alert" {
  for_each = local.alerts
  project  = var.project
  name     = "brujula/${each.key}"
  filter   = "resource.type=\"cloud_run_revision\" AND jsonPayload.alert=\"${each.key}\""
  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
  }
}

resource "google_monitoring_alert_policy" "log" {
  for_each              = local.alerts
  project               = var.project
  display_name          = each.value
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.email.id]
  conditions {
    display_name = each.key
    condition_threshold {
      filter          = "metric.type=\"logging.googleapis.com/user/${google_logging_metric.alert[each.key].name}\" AND resource.type=\"cloud_run_revision\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"
      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }
}

# Lotes entregados por destino y resultado: la línea `metric: entrega` del pipeline.
resource "google_logging_metric" "deliveries" {
  project = var.project
  name    = "brujula/entregas"
  filter  = "resource.type=\"cloud_run_revision\" AND jsonPayload.metric=\"entrega\""
  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    labels {
      key        = "target"
      value_type = "STRING"
    }
    labels {
      key        = "result"
      value_type = "STRING"
    }
  }
  label_extractors = {
    target = "EXTRACT(jsonPayload.target_id)"
    result = "EXTRACT(jsonPayload.result)"
  }
}

# Un destino que falla cinco lotes en 10 minutos, aunque el disyuntor aún no se haya abierto.
resource "google_monitoring_alert_policy" "delivery_errors" {
  project               = var.project
  display_name          = "Un destino falla en sus entregas"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.email.id]
  conditions {
    display_name = "Lotes fallidos por destino"
    condition_threshold {
      filter          = "metric.type=\"logging.googleapis.com/user/${google_logging_metric.deliveries.name}\" AND resource.type=\"cloud_run_revision\" AND metric.label.result=\"error\""
      comparison      = "COMPARISON_GT"
      threshold_value = 4
      duration        = "0s"
      aggregations {
        alignment_period     = "600s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["metric.label.target"]
      }
    }
  }
}

resource "google_monitoring_alert_policy" "dlq" {
  project               = var.project
  display_name          = "Mensajes en una DLQ"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.email.id]
  conditions {
    display_name = "DLQ con mensajes"
    condition_threshold {
      filter          = "metric.type=\"pubsub.googleapis.com/subscription/num_undelivered_messages\" AND resource.type=\"pubsub_subscription\" AND resource.label.subscription_id=monitoring.regex.full_match(\".*-dlq-sub\")"
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"
      aggregations {
        alignment_period   = "60s"
        per_series_aligner = "ALIGN_MAX"
      }
    }
  }
}

resource "google_monitoring_alert_policy" "errors" {
  project               = var.project
  display_name          = "Errores 5xx por encima del 1 %"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.email.id]
  conditions {
    display_name = "5xx / total"
    condition_threshold {
      filter             = "metric.type=\"run.googleapis.com/request_count\" AND resource.type=\"cloud_run_revision\" AND metric.label.response_code_class=\"5xx\""
      denominator_filter = "metric.type=\"run.googleapis.com/request_count\" AND resource.type=\"cloud_run_revision\""
      comparison         = "COMPARISON_GT"
      threshold_value    = 0.01
      duration           = "300s"
      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_RATE"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["resource.label.service_name"]
      }
      denominator_aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_RATE"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["resource.label.service_name"]
      }
    }
  }
}

resource "google_monitoring_alert_policy" "latency" {
  project               = var.project
  display_name          = "Latencia p95 de ingress por encima de 2 s"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.email.id]
  conditions {
    display_name = "p95"
    condition_threshold {
      filter          = "metric.type=\"run.googleapis.com/request_latencies\" AND resource.type=\"cloud_run_revision\" AND resource.label.service_name=\"ingress\""
      comparison      = "COMPARISON_GT"
      threshold_value = 2000
      duration        = "300s"
      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_PERCENTILE_95"
        cross_series_reducer = "REDUCE_MAX"
      }
    }
  }
}
