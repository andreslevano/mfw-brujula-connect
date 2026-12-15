import logging
from datetime import timedelta

import requests

from odoo import api, fields, models

from ..firma import cabeceras, cuerpo

_logger = logging.getLogger(__name__)

TIMEOUT = 10
MAX_HORAS = 24
LOTE = 200


class BrujulaAviso(models.Model):
    """Bandeja de salida: el aviso se guarda en la misma transacción que el cambio y se envía después.

    Si la transacción se deshace, no hay aviso; si Brújula no responde, se reintenta y no se pierde.
    """

    _name = "brujula.aviso"
    _description = "Aviso pendiente para Brújula"
    _order = "id"

    res_model = fields.Char(string="Modelo", required=True)
    res_id = fields.Integer(string="Registro", required=True)
    record_write_date = fields.Char(string="Fecha del cambio", required=True)
    action = fields.Selection([("create", "Alta"), ("write", "Cambio"), ("unlink", "Borrado")], string="Acción", required=True)
    origin = fields.Char(string="Origen")
    state = fields.Selection(
        [("pendiente", "Pendiente"), ("enviado", "Enviado"), ("error", "Error")],
        string="Estado", default="pendiente", required=True, index=True,
    )
    attempts = fields.Integer(string="Intentos", default=0)
    next_try = fields.Datetime(string="Próximo intento", default=fields.Datetime.now, index=True)
    last_error = fields.Char(string="Último error")

    @api.model
    def _encolar(self, filas):
        """`filas`: (modelo, id, write_date, acción, origen). Descarta las repetidas en la misma transacción."""
        Aviso = self.sudo()
        campos = ("res_model", "res_id", "record_write_date", "action", "origin")
        # Solo las de esta transacción: un aviso anterior aún pendiente puede estar saliendo ahora mismo.
        previos = Aviso.search([("create_date", "=", self.env.cr.now()), ("res_id", "in", [f[1] for f in filas])])
        vistos = {tuple(a[c] or None for c in campos) for a in previos}
        nuevas = [dict(zip(campos, f)) for f in dict.fromkeys(filas) if f not in vistos]
        if nuevas:
            Aviso.create(nuevas)
            # Se ejecuta en cuanto se confirma la transacción, fuera de la petición del usuario.
            self.env.ref("brujula_connector.cron_enviar_avisos").sudo()._trigger()

    @api.model
    def _cron_enviar(self):
        params = self.env["ir.config_parameter"].sudo()
        url, secret = params.get_param("brujula.url"), params.get_param("brujula.secret")
        if not url or not secret:
            return
        ahora = fields.Datetime.now()
        pendientes = self.search([("state", "=", "pendiente"), ("next_try", "<=", ahora)], limit=LOTE)
        for aviso in pendientes:
            aviso._enviar(url, secret)
            # Cada envío se confirma por separado: un corte no repite los que ya salieron.
            self.env.cr.commit()
        if len(pendientes) == LOTE:
            self.env.ref("brujula_connector.cron_enviar_avisos")._trigger()
        self.search([("state", "=", "enviado"), ("write_date", "<", ahora - timedelta(days=7))], limit=5000).unlink()

    def _enviar(self, url, secret):
        self.ensure_one()
        body = cuerpo(self.res_model, self.res_id, self.record_write_date, self.action, self.origin or None)
        try:
            res = requests.post(url, data=body, headers=cabeceras(secret, body), timeout=TIMEOUT, allow_redirects=False)
            error = None if res.status_code == 202 else f"HTTP {res.status_code}"
            definitivo = res.status_code == 400
        except requests.RequestException as e:
            error, definitivo = type(e).__name__, False
        intentos = self.attempts + 1
        if error is None:
            self.write({"state": "enviado", "attempts": intentos, "last_error": False})
            return
        caducado = self.create_date < fields.Datetime.now() - timedelta(hours=MAX_HORAS)
        self.write({
            "state": "error" if definitivo or caducado else "pendiente",
            "attempts": intentos,
            "last_error": error,
            "next_try": fields.Datetime.now() + timedelta(minutes=min(2 ** intentos, 60)),
        })
        _logger.warning("Aviso a Brújula sin aceptar: %s %s, intento %s: %s", self.res_model, self.res_id, intentos, error)

    def action_reintentar(self):
        self.write({"state": "pendiente", "next_try": fields.Datetime.now()})
        self.env.ref("brujula_connector.cron_enviar_avisos").sudo()._trigger()
