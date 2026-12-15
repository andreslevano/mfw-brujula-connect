variable "project" {
  type        = string
  default     = "brujula-prd"
  description = "TODO(brujula): confirmar el ID real del proyecto."
}
variable "region" {
  type    = string
  default = "europe-southwest1"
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
  description = "TODO(brujula): dominio real, hooks.<dominio-mfw>."
}
variable "console_domain" {
  type        = string
  description = "TODO(brujula): dominio real, connect.<dominio-mfw>."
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
variable "odoo_mfw_url" {
  type        = string
  description = "TODO(brujula): URL del Odoo de MFW."
}
variable "avocat_url" {
  type        = string
  description = "TODO(brujula): URL de la API de provisión de Avocat."
}
variable "norte_url" {
  type        = string
  description = "TODO(brujula): URL de la API de provisión de Norte."
}
variable "firebase_web_api_key" {
  type        = string
  description = "Clave web de Firebase. Identifica el proyecto ante el navegador; no es un secreto."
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
  description = "TODO(brujula): email del equipo que recibe las alertas."
}
