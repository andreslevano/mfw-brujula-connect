# Los servicios salen por esta VPC. Con acceso privado a Google, las llamadas entre ellos cuentan como internas;
# el resto sale por NAT con una IP fija, que el cliente puede permitir en su Odoo.
variable "project" { type = string }
variable "region" { type = string }

resource "google_compute_network" "brujula" {
  project                 = var.project
  name                    = "brujula"
  auto_create_subnetworks = false
}

resource "google_compute_subnetwork" "run" {
  project                  = var.project
  name                     = "run"
  region                   = var.region
  network                  = google_compute_network.brujula.id
  ip_cidr_range            = "10.10.0.0/22"
  private_ip_google_access = true
}

resource "google_compute_address" "egress" {
  project = var.project
  name    = "brujula-salida"
  region  = var.region
}

resource "google_compute_router" "this" {
  project = var.project
  name    = "brujula"
  region  = var.region
  network = google_compute_network.brujula.id
}

resource "google_compute_router_nat" "this" {
  project                            = var.project
  name                               = "brujula"
  router                             = google_compute_router.this.name
  region                             = var.region
  nat_ip_allocate_option             = "MANUAL_ONLY"
  nat_ips                            = [google_compute_address.egress.self_link]
  source_subnetwork_ip_ranges_to_nat = "ALL_SUBNETWORKS_ALL_IP_RANGES"
}

output "network" { value = google_compute_network.brujula.name }
output "subnetwork" { value = google_compute_subnetwork.run.name }
output "egress_ip" { value = google_compute_address.egress.address }
