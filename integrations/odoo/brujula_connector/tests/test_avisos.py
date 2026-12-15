"""Tests para un Odoo 19 de pruebas: odoo-bin -d <bd> -i brujula_connector --test-tags /brujula_connector --stop-after-init"""

from unittest.mock import patch

from odoo.exceptions import ValidationError
from odoo.tests import TransactionCase, tagged


@tagged("post_install", "-at_install")
class TestAvisos(TransactionCase):
    def setUp(self):
        super().setUp()
        self.params = self.env["ir.config_parameter"].sudo()
        self.params.set_param("brujula.url", "https://hooks.example/hooks/erp/tn_prueba")
        self.params.set_param("brujula.secret", "test-only-secret")
        self.params.set_param("brujula.tipo", "cliente")

    def avisos(self, record):
        return self.env["brujula.aviso"].search([("res_model", "=", record._name), ("res_id", "=", record.id)])

    def test_un_cambio_deja_un_solo_aviso(self):
        product = self.env["product.product"].create({"name": "Uva", "default_code": "MAT-1"})
        product.write({"weight": 2})
        product.write({"weight": 3})
        self.assertEqual(sorted(self.avisos(product).mapped("action")), ["create", "write"])

    def test_cambio_en_la_plantilla_avisa_de_la_variante(self):
        product = self.env["product.product"].create({"name": "Uva"})
        self.avisos(product).unlink()
        product.product_tmpl_id.write({"name": "Uva roja"})
        self.assertEqual(self.avisos(product).action, "write")

    def test_resultado_de_brujula_va_marcado(self):
        product = self.env["product.product"].create({"name": "Uva"})
        self.avisos(product).unlink()
        product.write({"x_brujula_kg_co2e": 1.5})
        self.assertEqual(self.avisos(product).origin, "brujula")

    def test_mfw_solo_avisa_de_sus_clientes(self):
        self.params.set_param("brujula.tipo", "mfw")
        otro = self.env["res.partner"].create({"name": "Contacto"})
        cliente = self.env["res.partner"].create({"name": "Cliente", "x_brujula_cliente": True})
        self.assertFalse(self.avisos(otro))
        self.assertFalse(self.avisos(cliente).origin)
        cliente.write({"x_brujula_cliente": False})
        self.assertIn("write", self.avisos(cliente).mapped("action"))

    def test_sin_configurar_no_guarda_nada(self):
        self.params.set_param("brujula.url", False)
        self.assertFalse(self.avisos(self.env["product.product"].create({"name": "Uva"})))

    def test_envio_y_reintento(self):
        aviso = self.avisos(self.env["product.product"].create({"name": "Uva"}))
        with patch("odoo.addons.brujula_connector.models.aviso.requests.post") as post:
            post.return_value.status_code = 503
            aviso._enviar("https://hooks.example", "test-only-secret")
            self.assertEqual((aviso.state, aviso.attempts), ("pendiente", 1))
            post.return_value.status_code = 202
            aviso._enviar("https://hooks.example", "test-only-secret")
            self.assertEqual(aviso.state, "enviado")
            nonces = [c.kwargs["headers"]["X-Brujula-Nonce"] for c in post.call_args_list]
            self.assertNotEqual(*nonces)

    def test_url_sin_https(self):
        with self.assertRaises(ValidationError):
            self.env["res.config.settings"].create({"brujula_url": "http://hooks.example"})
