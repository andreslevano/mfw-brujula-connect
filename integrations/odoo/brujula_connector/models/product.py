from odoo import fields, models


class ProductProduct(models.Model):
    _inherit = "product.product"

    # Los escribe Brújula con los resultados de Norte (definición, flujo C).
    x_brujula_kg_co2e = fields.Float(string="Huella de carbono (kg CO2e)", digits=(16, 6), readonly=True, copy=False)
    x_brujula_l_agua = fields.Float(string="Huella hídrica (l)", digits=(16, 6), readonly=True, copy=False)
    x_brujula_metodologia = fields.Char(string="Metodología", readonly=True, copy=False)
    x_brujula_calculado_en = fields.Char(string="Calculado en", readonly=True, copy=False)
    x_brujula_version = fields.Char(string="Versión del cálculo", readonly=True, copy=False)
