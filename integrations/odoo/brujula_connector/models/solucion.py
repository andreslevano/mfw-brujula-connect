from odoo import fields, models


class BrujulaSolucion(models.Model):
    _name = "brujula.solucion"
    _description = "Solución conectada a Brújula"
    _order = "sequence, id"

    name = fields.Char(string="Nombre", required=True)
    code = fields.Char(string="Código", required=True, help="Identificador que espera Brújula. No cambiarlo.")
    sequence = fields.Integer(default=10)

    _code_unique = models.Constraint("unique(code)", "Ya existe una solución con ese código.")
