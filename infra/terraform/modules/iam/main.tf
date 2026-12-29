# Una cuenta por servicio y dos para quien los invoca. Permisos por recurso siempre que se puede.
variable "project" { type = string }
variable "project_number" { type = string }
variable "topics" { type = map(string) }
variable "bucket" { type = string }
variable "dataset_id" { type = string }
variable "table_id" { type = string }
variable "config_table_id" { type = string }
variable "access_table_id" { type = string }
variable "secret_ids" { type = map(string) }
# Plan, punto 7: la consola deja los papeles amplios de Identity Platform por `brujulaConsoleIdentity`. Va en dos
# despliegues: primero el papel propio junto a los amplios (no cambia nada y prueba los nombres de permiso); después,
# `true`, que quita los amplios. Si algo falla en prd, volver a `false` los devuelve (docs/OPERACION.md).
variable "console_identity_narrow" {
  type    = bool
  default = false
}
variable "wif_pool" {
  type    = string
  default = "github"
}

locals {
  services = ["ingress", "orchestrator", "pipeline", "erp-connector", "console"]
  backends = ["ingress", "orchestrator", "pipeline", "erp-connector"]
  member   = { for k, sa in google_service_account.this : k => "serviceAccount:${sa.email}" }

  project_roles = merge([
    for s, roles in {
      ingress         = ["roles/datastore.user"] # nonces y cuarentena de Q01, ver ADR 0019
      orchestrator    = ["roles/datastore.user", "roles/workflows.invoker", "roles/identityplatform.admin"]
      pipeline        = ["roles/datastore.user", "roles/aiplatform.user"]
      "erp-connector" = ["roles/datastore.user"]
      # La consola crea y gestiona cuentas dentro del tenant de cada cliente (invitaciones, roles, retirar: ADR 0028).
      # `firebaseauth.admin` no alcanza a los tenants: en prd daba auth/insufficient-permission al aceptar una
      # invitación. Mientras `console_identity_narrow` sea `false`, sigue con `identityplatform.admin`, además del
      # papel propio `brujulaConsoleIdentity` de abajo.
      console = concat(["roles/datastore.user", "roles/bigquery.jobUser"], var.console_identity_narrow ? [] : ["roles/firebaseauth.admin", "roles/identityplatform.admin"])
      # Arranque de la plataforma (ADR 0032): tenants y cuentas de Identity Platform, y la migración en Firestore.
      bootstrap = ["roles/datastore.user", "roles/identityplatform.admin"]
      workflows = ["roles/logging.logWriter"]
    } : { for r in roles : "${s}:${r}" => { who = s, role = r } }
  ]...)

  topic_publishers = {
    ingress = ["control.cliente", "data.erp.changed", "data.resultado"]
    # Reenviar una entrega fallida la vuelve a publicar en su topic: todos los de datos.
    pipeline = [
      "data.writeback", "data.delivery", "data.erp.changed", "data.material", "data.proveedor", "data.bom", "data.almacen", "data.resultado",
    ]
    "erp-connector" = ["data.material", "data.proveedor", "data.bom", "data.almacen"]
  }

  secret_readers = {
    ingress      = ["odoo-mfw-webhook-hmac", "product-norte-webhook-hmac"]
    orchestrator = ["odoo-mfw-api-key", "oauth-client-avocat", "oauth-client-norte"]
    pipeline     = ["oauth-client-avocat", "oauth-client-norte"]
  }
  erp_secrets = "projects/${var.project_number}/secrets/erp-"
  # Credenciales y firmas de webhook de los sistemas de cada cliente (plan, PR 6): las gestiona el orquestador.
  sys_secrets = "projects/${var.project_number}/secrets/sys-"
}

resource "google_service_account" "this" {
  for_each   = toset(concat(local.services, ["workflows", "invoker", "bootstrap"]))
  project    = var.project
  account_id = "brujula-${each.key}"
}

resource "google_project_iam_member" "roles" {
  for_each = local.project_roles
  project  = var.project
  role     = each.value.role
  member   = local.member[each.value.who]
}

# Solo lo que la consola usa (plan, punto 7). Cuentas del nivel de proyecto y de cada tenant: crear, leer y listar,
# cambiar (claims, revocar, desactivar), borrar y abrir la sesión (cookie). Tenants: crear, leer y listar, para el alta
# de clientes. Sin borrar tenants, sin configuración del proyecto y sin IAM. El enlace de acceso usa la API key pública.
resource "google_project_iam_custom_role" "console_identity" {
  project     = var.project
  role_id     = "brujulaConsoleIdentity"
  title       = "Brújula: cuentas desde la consola"
  permissions = [
    "firebaseauth.users.create",
    "firebaseauth.users.createSession",
    "firebaseauth.users.delete",
    "firebaseauth.users.get",
    "firebaseauth.users.update",
    "identitytoolkit.tenants.create",
    "identitytoolkit.tenants.get",
    "identitytoolkit.tenants.list",
  ]
}
resource "google_project_iam_member" "console_identity" {
  project = var.project
  role    = google_project_iam_custom_role.console_identity.id
  member  = local.member["console"]
}

resource "google_pubsub_topic_iam_member" "publishers" {
  for_each = merge([for s, topics in local.topic_publishers : { for t in topics : "${s}:${t}" => { who = s, topic = t } }]...)
  project  = var.project
  topic    = var.topics[each.value.topic]
  role     = "roles/pubsub.publisher"
  member   = local.member[each.value.who]
}

# Pub/Sub firma los push con `invoker`: su agente tiene que poder emitir tokens de esa cuenta.
resource "google_service_account_iam_member" "pubsub_token" {
  service_account_id = google_service_account.this["invoker"].name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = "serviceAccount:service-${var.project_number}@gcp-sa-pubsub.iam.gserviceaccount.com"
}

resource "google_storage_bucket_iam_member" "payloads" {
  for_each = toset(local.backends)
  bucket   = var.bucket
  role     = "roles/storage.objectUser"
  member   = local.member[each.key]
}

# Solo inserción en streaming: sin `bigquery.jobs.create` nadie puede lanzar un UPDATE o un DELETE.
resource "google_project_iam_custom_role" "lineage_appender" {
  project     = var.project
  role_id     = "brujulaLineageAppender"
  title       = "Brújula: añadir lineage"
  permissions = ["bigquery.tables.get", "bigquery.tables.updateData"]
}
resource "google_bigquery_table_iam_member" "append" {
  for_each   = toset(local.backends)
  project    = var.project
  dataset_id = var.dataset_id
  table_id   = var.table_id
  role       = google_project_iam_custom_role.lineage_appender.id
  member     = local.member[each.key]
}
resource "google_bigquery_table_iam_member" "read" {
  project    = var.project
  dataset_id = var.dataset_id
  table_id   = var.table_id
  role       = "roles/bigquery.dataViewer"
  member     = local.member["console"]
}

# Configuración de conexiones: la escribe solo el orquestador y la lee la consola (historial y auditoría).
resource "google_bigquery_table_iam_member" "config_append" {
  project    = var.project
  dataset_id = var.dataset_id
  table_id   = var.config_table_id
  role       = google_project_iam_custom_role.lineage_appender.id
  member     = local.member["orchestrator"]
}
resource "google_bigquery_table_iam_member" "config_read" {
  project    = var.project
  dataset_id = var.dataset_id
  table_id   = var.config_table_id
  role       = "roles/bigquery.dataViewer"
  member     = local.member["console"]
}

# Accesos de la plataforma: los escribe y los lee solo la consola, que es donde están las vistas de plataforma.
resource "google_bigquery_table_iam_member" "access_append" {
  project    = var.project
  dataset_id = var.dataset_id
  table_id   = var.access_table_id
  role       = google_project_iam_custom_role.lineage_appender.id
  member     = local.member["console"]
}
resource "google_bigquery_table_iam_member" "access_read" {
  project    = var.project
  dataset_id = var.dataset_id
  table_id   = var.access_table_id
  role       = "roles/bigquery.dataViewer"
  member     = local.member["console"]
}

resource "google_secret_manager_secret_iam_member" "fixed" {
  for_each  = merge([for s, names in local.secret_readers : { for n in names : "${s}:${n}" => { who = s, name = n } }]...)
  project   = var.project
  secret_id = var.secret_ids[each.value.name]
  role      = "roles/secretmanager.secretAccessor"
  member    = local.member[each.value.who]
}

# Secretos por tenant: se crean en ejecución, así que el acceso se limita por prefijo del nombre.
resource "google_project_iam_custom_role" "secret_creator" {
  project     = var.project
  role_id     = "brujulaSecretCreator"
  title       = "Brújula: crear secretos de ERP"
  permissions = ["secretmanager.secrets.create"]
}
resource "google_project_iam_member" "erp_secret_create" {
  project = var.project
  role    = google_project_iam_custom_role.secret_creator.id
  member  = local.member["erp-connector"]
}
resource "google_project_iam_member" "erp_secrets" {
  for_each = toset(["roles/secretmanager.secretAccessor", "roles/secretmanager.secretVersionManager"])
  project  = var.project
  role     = each.key
  member   = local.member["erp-connector"]
  condition {
    title      = "solo-secretos-erp"
    expression = "resource.name.startsWith(\"${local.erp_secrets}\")"
  }
}
resource "google_project_iam_member" "sys_secret_create" {
  project = var.project
  role    = google_project_iam_custom_role.secret_creator.id
  member  = local.member["orchestrator"]
}
resource "google_project_iam_member" "sys_secrets" {
  for_each = toset(["roles/secretmanager.secretAccessor", "roles/secretmanager.secretVersionManager"])
  project  = var.project
  role     = each.key
  member   = local.member["orchestrator"]
  condition {
    title      = "solo-secretos-de-sistemas"
    expression = "resource.name.startsWith(\"${local.sys_secrets}\")"
  }
}
# Orígenes configurados (plan, PR 7): ingress verifica sus firmas y el erp-connector lee con su credencial.
resource "google_project_iam_member" "ingress_sys_hmac" {
  project = var.project
  role    = "roles/secretmanager.secretAccessor"
  member  = local.member["ingress"]
  condition {
    title      = "solo-firmas-de-sistemas"
    expression = "resource.name.startsWith(\"${local.sys_secrets}\") && resource.name.extract(\"secrets/{name}/versions\").endsWith(\"-webhook-hmac\")"
  }
}
resource "google_project_iam_member" "erp_connector_sys_read" {
  project = var.project
  role    = "roles/secretmanager.secretAccessor"
  member  = local.member["erp-connector"]
  condition {
    title      = "solo-lectura-de-sistemas"
    expression = "resource.name.startsWith(\"${local.sys_secrets}\")"
  }
}
resource "google_project_iam_member" "ingress_erp_hmac" {
  project = var.project
  role    = "roles/secretmanager.secretAccessor"
  member  = local.member["ingress"]
  condition {
    title      = "solo-firmas-de-erp"
    expression = "resource.name.startsWith(\"${local.erp_secrets}\") && resource.name.extract(\"secrets/{name}/versions\").endsWith(\"-webhook-hmac\")"
  }
}

output "emails" { value = { for k, sa in google_service_account.this : k => sa.email } }

# Solo un workflow de la rama main de este repositorio puede usar la cuenta del bootstrap. El proveedor de la federación
# ya solo admite este repositorio (scripts/bootstrap-gcp.sh); aquí se limita además a la rama.
resource "google_service_account_iam_member" "bootstrap_wif" {
  service_account_id = google_service_account.this["bootstrap"].name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/projects/${var.project_number}/locations/global/workloadIdentityPools/${var.wif_pool}/attribute.ref/refs/heads/main"
}
