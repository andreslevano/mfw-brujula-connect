# PROPUESTA, sin aplicar: no está en envs/prd, así que Terraform no la lee.
# Para adoptarla: copiar este fichero a envs/prd, lanzar el workflow deploy y leer el plan.
# El plan debe decir "1 to import, 0 to add, 1 to change, 0 to destroy" para esta clave.
# Si dice "destroy" o "replace", no aprobar.
#
# Restringe la clave del navegador que creó Firebase:
# - solo se acepta desde los dominios de la consola;
# - solo sirve para Identity Toolkit y Token Service, lo único que usa el acceso por enlace de email.
# No se gestiona aquí la configuración de Identity Platform (dominios autorizados, multi-tenancy,
# registro): se hizo en la consola y declararla a medias podría devolver campos a su valor por defecto.

import {
  to = google_apikeys_key.browser
  id = "projects/brujula-mfw/locations/global/keys/dae1590b-ace7-4735-8422-a333ed47ae40"
}

resource "google_apikeys_key" "browser" {
  project      = var.project
  name         = "dae1590b-ace7-4735-8422-a333ed47ae40"
  display_name = "Browser key (auto created by Firebase)"

  restrictions {
    browser_key_restrictions {
      allowed_referrers = [
        "https://${var.console_domain}/*",
        "https://${var.project}.web.app/*",
        # El enlace del email pasa por el dominio de autenticación antes de volver a la consola.
        "https://${var.project}.firebaseapp.com/*",
        "http://localhost:3000/*",
      ]
    }
    api_targets { service = "identitytoolkit.googleapis.com" }
    api_targets { service = "securetoken.googleapis.com" }
  }

  # Borrarla deja sin acceso a todos los usuarios hasta reconstruir la consola con otra clave.
  lifecycle { prevent_destroy = true }
}
