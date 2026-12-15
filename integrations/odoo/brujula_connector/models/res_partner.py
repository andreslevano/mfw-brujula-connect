from odoo import fields, models


class ResPartner(models.Model):
    _inherit = "res.partner"

    x_brujula_cliente = fields.Boolean(
        string="Cliente de Brújula", copy=False, help="Al marcarlo se da de alta al cliente; al desmarcarlo, de baja."
    )
    x_brujula_soluciones = fields.Many2many(
        "brujula.solucion", "brujula_partner_solucion_rel", "partner_id", "solucion_id",
        string="Soluciones contratadas", copy=False,
    )
