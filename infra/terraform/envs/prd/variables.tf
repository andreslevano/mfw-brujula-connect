variable "project" {
  type    = string
  default = "brujula-mfw"
}
variable "region" {
  type    = string
  default = "europe-southwest1"
}
variable "scheduler_region" {
  type        = string
  default     = "europe-west1"
  description = "Cloud Scheduler no existe en europe-southwest1. Solo dispara los jobs: no guarda ni procesa datos (ADR 0012)."
}
variable "workflows_region" {
  type        = string
  default     = "europe-southwest1"
  description = "Si Workflows no está disponible en Madrid, usar europe-west1 (ADR 0012)."
}
variable "image_tag" {
  type        = string
  description = "SHA del commit con el que se han construido las imágenes."
}
variable "hooks_domain" {
  type        = string
  default     = "hooks-brujula.madcloudconsulting.com"
  description = "Dominio de los webhooks, detrás del balanceador con Cloud Armor."
}
variable "console_domain" {
  type        = string
  default     = "connect-brujula.madcloudconsulting.com"
  description = "Dominio de la consola y el portal."
}
variable "console_entry" {
  type        = string
  default     = "hosting"
  description = "Entrada de la consola: `hosting` (Firebase Hosting) o `load_balancer` (con Cloud Armor). Ver ADR 0018."
  validation {
    condition     = contains(["hosting", "load_balancer"], var.console_entry)
    error_message = "Solo `hosting` o `load_balancer`."
  }
}
# Vacía: la conexión queda desactivada y el servicio arranca igual (ver `optionalUrl`).
variable "odoo_mfw_url" {
  type        = string
  default     = ""
  description = "TODO(brujula): URL del Odoo de MFW. Pendiente: sin ella no llegan altas ni bajas de clientes."
}
variable "avocat_url" {
  type        = string
  default     = ""
  description = "TODO(brujula): URL de la API de provisión de Avocat. Vacía: la provisión de Avocat se reintenta como producto caído."
}
variable "norte_url" {
  type        = string
  default     = ""
  description = "TODO(brujula): URL de la API de provisión de Norte. Vacía: igual que Avocat."
}
variable "vertex_location" {
  type        = string
  default     = "europe-west1"
  description = "TODO(brujula): confirmar si Gemini está disponible en europe-southwest1 (ADR 0012)."
}
variable "vertex_model" {
  type        = string
  default     = "gemini-2.5-flash"
  description = "TODO(brujula): confirmar el modelo."
}
variable "alert_email" {
  type        = string
  description = "Email que recibe las alertas. TODO(brujula): cambiar por un buzón del equipo cuando exista."
}

variable "console_identity_narrow" {
  description = "Quita a la consola los papeles amplios de Identity Platform y deja solo brujulaConsoleIdentity (plan, punto 7)."
  type        = bool
  default     = false
}
