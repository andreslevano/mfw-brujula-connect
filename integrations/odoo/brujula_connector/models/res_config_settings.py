from urllib.parse import urlsplit

from odoo import api, fields, models
from odoo.exceptions import ValidationError


class ResConfigSettings(models.TransientModel):
    _inherit = "res.config.settings"

    brujula_tipo = fields.Selection(
        [("cliente", "Odoo de un cliente"), ("mfw", "Odoo de MobilityForWork")],
        string="Tipo de instalación", config_parameter="brujula.tipo", default="cliente",
    )
    brujula_url = fields.Char(string="URL de avisos", config_parameter="brujula.url")
    brujula_secret = fields.Char(string="Secreto de firma", config_parameter="brujula.secret")

    @api.constrains("brujula_url")
    def _check_brujula_url(self):
        for r in self.filtered("brujula_url"):
            partes = urlsplit(r.brujula_url)
            if partes.scheme != "https" and partes.hostname not in ("localhost", "127.0.0.1"):
                raise ValidationError(self.env._("La URL de avisos de Brújula debe empezar por https://"))
