from odoo import api, fields, models

# Modelos que vigila cada instalación. `mrp` y `stock` pueden no estar: por eso se vigila desde `base`.
VIGILADOS = {
    "mfw": {"res.partner"},
    "cliente": {"product.product", "product.template", "res.partner", "mrp.bom", "mrp.bom.line", "stock.warehouse"},
}
TODOS = set().union(*VIGILADOS.values())
# Los marca una persona en el Odoo de MFW: no son resultados que escriba Brújula.
CAMPOS_DE_PERSONAS = {"x_brujula_cliente", "x_brujula_soluciones"}


def _es_de_brujula(vals):
    """Solo resultados de Brújula: el aviso se marca para que no vuelva a entrar (anti-eco)."""
    return bool(vals) and all(f.startswith("x_brujula_") and f not in CAMPOS_DE_PERSONAS for f in vals)


class Base(models.AbstractModel):
    _inherit = "base"

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        if self._name in TODOS:
            records._brujula_avisar("create")
        return records

    def write(self, vals):
        if self._name not in TODOS:
            return super().write(vals)
        eran_clientes = self._brujula_clientes()
        res = super().write(vals)
        self._brujula_avisar("write", origin="brujula" if _es_de_brujula(vals) else None, antes=eran_clientes)
        return res

    def unlink(self):
        if self._name not in TODOS:
            return super().unlink()
        # Una línea borrada es un cambio de su BOM; una plantilla borrada, el borrado de sus variantes.
        if self._name == "mrp.bom.line":
            boms = self.sudo().bom_id
            res = super().unlink()
            boms.exists()._brujula_avisar("write")
            return res
        self._brujula_avisar("unlink")
        return super().unlink()

    def _brujula_clientes(self):
        if self._name != "res.partner":
            return set()
        return set(self.sudo().filtered("x_brujula_cliente").ids)

    def _brujula_avisar(self, action, origin=None, antes=frozenset()):
        params = self.env["ir.config_parameter"].sudo()
        tipo = params.get_param("brujula.tipo", "cliente")
        if not self or not params.get_param("brujula.url") or self._name not in VIGILADOS.get(tipo, ()):
            return
        records = self.sudo()
        if tipo == "mfw":
            # El resto de contactos de MFW no le incumbe a Brújula.
            records = records.filtered(lambda p: p.x_brujula_cliente or p.id in antes)
        elif self._name == "mrp.bom.line":
            records, action = records.bom_id, "write"
        elif self._name == "product.template":
            records = records.with_context(active_test=False).product_variant_ids
        ahora = fields.Datetime.to_string(self.env.cr.now().replace(microsecond=0))
        self.env["brujula.aviso"]._encolar([
            (records._name, r.id, ahora if action == "unlink" else fields.Datetime.to_string(r.write_date), action, origin)
            for r in records
        ])
