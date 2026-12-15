"""Lo que se puede comprobar sin instalar Odoo: firma, anti-eco, sintaxis y referencias entre ficheros."""

import ast
import importlib.util
import json
import pathlib
import sys
import types
import unittest
import xml.etree.ElementTree as ET

MODULO = pathlib.Path(__file__).resolve().parent.parent / "brujula_connector"


def cargar(ruta):
    spec = importlib.util.spec_from_file_location(ruta.stem, ruta)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def odoo_de_mentira():
    odoo = types.ModuleType("odoo")
    odoo.api = types.SimpleNamespace(model_create_multi=lambda f: f, model=lambda f: f)
    odoo.fields = types.SimpleNamespace()
    odoo.models = types.SimpleNamespace(AbstractModel=object)
    sys.modules["odoo"] = odoo


class TestSinOdoo(unittest.TestCase):
    def test_firma_vector_conocido(self):
        firma = cargar(MODULO / "firma.py")
        body = firma.cuerpo("product.product", 4812, "2026-12-13 10:24:08", "write")
        self.assertEqual(json.loads(body), {"model": "product.product", "id": 4812, "write_date": "2026-12-13 10:24:08", "action": "write"})
        a, b = firma.cabeceras("test-only-secret", body), firma.cabeceras("test-only-secret", body)
        self.assertNotEqual(a["X-Brujula-Nonce"], b["X-Brujula-Nonce"])

    def test_anti_eco(self):
        odoo_de_mentira()
        es = cargar(MODULO / "models" / "base.py")._es_de_brujula
        self.assertTrue(es({"x_brujula_kg_co2e": 1, "x_brujula_version": "3"}))
        self.assertFalse(es({"x_brujula_kg_co2e": 1, "name": "x"}))
        self.assertFalse(es({"x_brujula_cliente": False}))
        self.assertFalse(es({}))

    def test_manifiesto_y_ficheros(self):
        manifest = ast.literal_eval((MODULO / "__manifest__.py").read_text())
        for nombre in manifest["data"]:
            ruta = MODULO / nombre
            self.assertTrue(ruta.exists(), nombre)
            if ruta.suffix == ".xml":
                ET.parse(ruta)
        for ruta in MODULO.rglob("*.py"):
            compile(ruta.read_text(), str(ruta), "exec")

    def test_soluciones_y_campos_que_espera_brujula(self):
        codigos = {f.text for f in ET.parse(MODULO / "data" / "brujula_solucion.xml").iter("field") if f.get("name") == "code"}
        self.assertEqual(codigos, {"avocat", "norte", "sur", "wm_suite", "manglai"})
        producto = (MODULO / "models" / "product.py").read_text()
        for campo in ("kg_co2e", "l_agua", "metodologia", "calculado_en", "version"):
            self.assertIn(f"x_brujula_{campo} =", producto)


if __name__ == "__main__":
    unittest.main()
