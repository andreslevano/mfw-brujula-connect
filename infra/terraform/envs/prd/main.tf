data "google_project" "this" { project_id = var.project }

locals {
  number = data.google_project.this.number
  # URL estable de Cloud Run: se conoce antes de crear el servicio y evita dependencias circulares.
  urls   = { for s in ["ingress", "orchestrator", "pipeline", "erp-connector", "console"] : s => "https://${s}-${local.number}.${var.region}.run.app" }
  images = { for s in keys(local.urls) : s => "${var.region}-docker.pkg.dev/${var.project}/brujula/${s}:${var.image_tag}" }
  sa     = module.iam.emails
  vpc    = { network = module.network.network, subnetwork = module.network.subnetwork }

  common = { BRUJULA_ENV = "prd", GOOGLE_CLOUD_PROJECT = var.project }
  # Quién puede llamar a cada servicio interno: se aplica en IAM y, además, dentro del propio servicio.
  callers = {
    orchestrator    = ["invoker", "workflows", "console"]
    pipeline        = ["invoker", "erp-connector", "console"]
    "erp-connector" = ["invoker", "orchestrator", "console"]
  }
  internal_env = {
    for s, who in local.callers : s => merge(local.common, {
      SERVICE_AUDIENCE = local.urls[s]
      ALLOWED_CALLERS  = join(",", [for w in who : local.sa[w]])
    })
  }
}

module "apis" {
  source  = "../../modules/apis"
  project = var.project
}

resource "google_artifact_registry_repository" "brujula" {
  project       = var.project
  location      = var.region
  repository_id = "brujula"
  format        = "DOCKER"
  docker_config { immutable_tags = true }
  depends_on = [module.apis]
}

module "kms" {
  source     = "../../modules/kms"
  project    = var.project
  region     = var.region
  depends_on = [module.apis]
}
module "storage" {
  source     = "../../modules/storage"
  project    = var.project
  region     = var.region
  kms_key_id = module.kms.key_id
}
module "bigquery" {
  source     = "../../modules/bigquery"
  project    = var.project
  region     = var.region
  kms_key_id = module.kms.key_id
}
module "secrets" {
  source     = "../../modules/secrets"
  project    = var.project
  region     = var.region
  depends_on = [module.apis]
}
module "network" {
  source     = "../../modules/network"
  project    = var.project
  region     = var.region
  depends_on = [module.apis]
}

module "iam" {
  source                  = "../../modules/iam"
  project                 = var.project
  project_number          = local.number
  topics                  = module.pubsub_topics.names
  bucket                  = module.storage.bucket
  dataset_id              = module.bigquery.dataset_id
  table_id                = module.bigquery.table_id
  config_table_id         = module.bigquery.config_table_id
  access_table_id         = module.bigquery.access_table_id
  console_identity_narrow = var.console_identity_narrow
  secret_ids              = module.secrets.ids
}

module "pubsub_topics" {
  source     = "../../modules/pubsub-topics"
  project    = var.project
  depends_on = [module.apis]
}
module "pubsub" {
  source               = "../../modules/pubsub"
  project              = var.project
  project_number       = local.number
  topics               = module.pubsub_topics.names
  dlqs                 = module.pubsub_topics.dlqs
  service_urls         = local.urls
  push_service_account = local.sa["invoker"]
  dlq_reader           = local.sa["pipeline"]
  depends_on           = [module.orchestrator, module.pipeline, module.erp_connector]
}

module "ingress" {
  source          = "../../modules/run"
  project         = var.project
  region          = var.region
  name            = "ingress"
  image           = local.images["ingress"]
  service_account = local.sa["ingress"]
  ingress         = "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"
  public          = true # la autenticación es la firma HMAC; solo se llega desde el balanceador
  min_instances   = 1    # responde en menos de 2 s también tras un rato sin tráfico
  env             = local.common

  # Una revisión nueva escribe y consulta columnas del lineage: la tabla se actualiza antes.
  depends_on = [module.bigquery]
}
module "orchestrator" {
  source          = "../../modules/run"
  project         = var.project
  region          = var.region
  name            = "orchestrator"
  image           = local.images["orchestrator"]
  service_account = local.sa["orchestrator"]
  ingress         = "INGRESS_TRAFFIC_INTERNAL_ONLY"
  invokers        = { for w in local.callers["orchestrator"] : w => local.sa[w] }
  vpc             = local.vpc
  env = merge(local.internal_env["orchestrator"], {
    ODOO_MFW_URL       = var.odoo_mfw_url
    AVOCAT_URL         = var.avocat_url
    NORTE_URL          = var.norte_url
    ERP_CONNECTOR_URL  = local.urls["erp-connector"]
    WORKFLOWS_LOCATION = var.workflows_region
  })

  # Una revisión nueva escribe y consulta columnas del lineage: la tabla se actualiza antes.
  depends_on = [module.bigquery]
}
module "pipeline" {
  source          = "../../modules/run"
  project         = var.project
  region          = var.region
  name            = "pipeline"
  image           = local.images["pipeline"]
  service_account = local.sa["pipeline"]
  ingress         = "INGRESS_TRAFFIC_INTERNAL_ONLY"
  invokers        = { for w in local.callers["pipeline"] : w => local.sa[w] }
  vpc             = local.vpc
  memory          = "1Gi"
  env = merge(local.internal_env["pipeline"], {
    AVOCAT_URL      = var.avocat_url
    NORTE_URL       = var.norte_url
    VERTEX_LOCATION = var.vertex_location
    VERTEX_MODEL    = var.vertex_model
  })

  # Una revisión nueva escribe y consulta columnas del lineage: la tabla se actualiza antes.
  depends_on = [module.bigquery]
}
module "erp_connector" {
  source          = "../../modules/run"
  project         = var.project
  region          = var.region
  name            = "erp-connector"
  image           = local.images["erp-connector"]
  service_account = local.sa["erp-connector"]
  ingress         = "INGRESS_TRAFFIC_INTERNAL_ONLY"
  invokers        = { for w in local.callers["erp-connector"] : w => local.sa[w] }
  vpc             = local.vpc
  cpu_always      = true
  memory          = "1Gi"
  env             = merge(local.internal_env["erp-connector"], { PIPELINE_URL = local.urls["pipeline"] })

  # Una revisión nueva escribe y consulta columnas del lineage: la tabla se actualiza antes.
  depends_on = [module.bigquery]
}
module "console" {
  source          = "../../modules/run"
  project         = var.project
  region          = var.region
  name            = "console"
  image           = local.images["console"]
  service_account = local.sa["console"]
  # Firebase Hosting llega desde internet; con el balanceador se puede cerrar (ADR 0018).
  ingress     = var.console_entry == "hosting" ? "INGRESS_TRAFFIC_ALL" : "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"
  public      = true # la sesión se comprueba en cada petición
  vpc         = local.vpc
  memory      = "1Gi"
  health_path = "/api/healthz"
  env = merge(local.common, {
    ORCHESTRATOR_URL  = local.urls["orchestrator"]
    PIPELINE_URL      = local.urls["pipeline"]
    ERP_CONNECTOR_URL = local.urls["erp-connector"]
    HOOKS_PUBLIC_URL  = "https://${var.hooks_domain}"
  })

  # Una revisión nueva escribe y consulta columnas del lineage: la tabla se actualiza antes.
  depends_on = [module.bigquery]
}

module "workflows" {
  source           = "../../modules/workflows"
  project          = var.project
  region           = var.workflows_region
  service_account  = local.sa["workflows"]
  orchestrator_url = local.urls["orchestrator"]
  depends_on       = [module.apis]
}
module "scheduler" {
  source          = "../../modules/scheduler"
  project         = var.project
  region          = var.scheduler_region
  service_urls    = local.urls
  service_account = local.sa["invoker"]
  depends_on      = [module.apis]
}
module "loadbalancer" {
  source  = "../../modules/loadbalancer"
  project = var.project
  region  = var.region
  hosts = merge(
    { hooks = { domain = var.hooks_domain, service = module.ingress.name } },
    var.console_entry == "load_balancer" ? { connect = { domain = var.console_domain, service = module.console.name } } : {},
  )
}
module "monitoring" {
  source      = "../../modules/monitoring"
  project     = var.project
  alert_email = var.alert_email
  depends_on  = [module.apis]
}
