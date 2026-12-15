# Entrada pública con Cloud Armor. `hosts` asocia cada dominio con su servicio de Cloud Run.
variable "project" { type = string }
variable "region" { type = string }
variable "hosts" { type = map(object({ domain = string, service = string })) }

resource "google_compute_global_address" "this" {
  project = var.project
  name    = "brujula-entrada"
}

resource "google_compute_managed_ssl_certificate" "this" {
  project = var.project
  # El certificado no se puede modificar: si cambian los dominios, se crea otro.
  name = "brujula-${substr(sha256(join(",", sort([for h in var.hosts : h.domain]))), 0, 8)}"
  managed { domains = sort([for h in var.hosts : h.domain]) }
  lifecycle { create_before_destroy = true }
}

resource "google_compute_security_policy" "this" {
  project = var.project
  name    = "brujula"

  dynamic "rule" {
    for_each = { for i, r in ["sqli", "xss", "lfi", "rfi", "rce", "protocolattack", "scannerdetection", "methodenforcement"] : r => 1000 + i * 10 }
    content {
      action      = "deny(403)"
      priority    = rule.value
      description = "OWASP: ${rule.key}"
      match {
        expr { expression = "evaluatePreconfiguredWaf('${rule.key}-v33-stable', {'sensitivity': 1})" }
      }
    }
  }

  rule {
    action      = "throttle"
    priority    = 2000
    description = "Webhooks: límite por IP y ruta"
    match {
      expr { expression = "request.path.startsWith('/hooks/')" }
    }
    rate_limit_options {
      conform_action = "allow"
      exceed_action  = "deny(429)"
      enforce_on_key_configs { enforce_on_key_type = "IP" }
      enforce_on_key_configs { enforce_on_key_type = "HTTP_PATH" }
      rate_limit_threshold {
        count        = 600
        interval_sec = 60
      }
    }
  }

  rule {
    action      = "throttle"
    priority    = 3000
    description = "Resto: límite por IP"
    match {
      versioned_expr = "SRC_IPS_V1"
      config { src_ip_ranges = ["*"] }
    }
    rate_limit_options {
      conform_action = "allow"
      exceed_action  = "deny(429)"
      enforce_on_key = "IP"
      rate_limit_threshold {
        count        = 300
        interval_sec = 60
      }
    }
  }

  rule {
    action   = "allow"
    priority = 2147483647
    match {
      versioned_expr = "SRC_IPS_V1"
      config { src_ip_ranges = ["*"] }
    }
  }
}

resource "google_compute_region_network_endpoint_group" "this" {
  for_each              = var.hosts
  project               = var.project
  region                = var.region
  name                  = "brujula-${each.key}"
  network_endpoint_type = "SERVERLESS"
  cloud_run { service = each.value.service }
}

resource "google_compute_backend_service" "this" {
  for_each              = var.hosts
  project               = var.project
  name                  = "brujula-${each.key}"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  protocol              = "HTTPS"
  security_policy       = google_compute_security_policy.this.id
  backend { group = google_compute_region_network_endpoint_group.this[each.key].id }
  log_config {
    enable      = true
    sample_rate = 1
  }
}

# Un dominio desconocido va al servicio de webhooks, que responde 404 a lo que no conoce.
resource "google_compute_url_map" "https" {
  project         = var.project
  name            = "brujula"
  default_service = google_compute_backend_service.this["hooks"].id
  dynamic "host_rule" {
    for_each = var.hosts
    content {
      hosts        = [host_rule.value.domain]
      path_matcher = host_rule.key
    }
  }
  dynamic "path_matcher" {
    for_each = var.hosts
    content {
      name            = path_matcher.key
      default_service = google_compute_backend_service.this[path_matcher.key].id
    }
  }
}

resource "google_compute_url_map" "http" {
  project = var.project
  name    = "brujula-http"
  default_url_redirect {
    https_redirect = true
    strip_query    = false
  }
}

resource "google_compute_ssl_policy" "this" {
  project         = var.project
  name            = "brujula"
  profile         = "MODERN"
  min_tls_version = "TLS_1_2"
}

resource "google_compute_target_https_proxy" "this" {
  project          = var.project
  name             = "brujula"
  url_map          = google_compute_url_map.https.id
  ssl_certificates = [google_compute_managed_ssl_certificate.this.id]
  ssl_policy       = google_compute_ssl_policy.this.id
}
resource "google_compute_target_http_proxy" "this" {
  project = var.project
  name    = "brujula"
  url_map = google_compute_url_map.http.id
}

resource "google_compute_global_forwarding_rule" "this" {
  for_each = {
    "443" = google_compute_target_https_proxy.this.id
    "80"  = google_compute_target_http_proxy.this.id
  }
  project               = var.project
  name                  = "brujula-${each.key}"
  ip_address            = google_compute_global_address.this.id
  port_range            = each.key
  target                = each.value
  load_balancing_scheme = "EXTERNAL_MANAGED"
}

output "ip" { value = google_compute_global_address.this.address }
