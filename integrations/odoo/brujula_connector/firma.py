"""Firma HMAC de los avisos (definición, sección 7.1). Sin dependencias de Odoo, para poder probarla sola."""

import hashlib
import hmac
import json
import time
import uuid


def cuerpo(model, record_id, write_date, action, origin=None):
    """Aviso mínimo: qué ha cambiado, nunca el dato."""
    aviso = {"model": model, "id": record_id, "write_date": write_date, "action": action}
    if origin:
        aviso["origin"] = origin
    return json.dumps(aviso, separators=(",", ":")).encode()


def firmar(secret, timestamp, nonce, raw_body):
    mensaje = f"{timestamp}.{nonce}.".encode() + raw_body
    return hmac.new(secret.encode(), mensaje, hashlib.sha256).hexdigest()


def cabeceras(secret, raw_body, ahora=None, nonce=None):
    """Cabeceras de un envío. Cada intento lleva hora y nonce nuevos: ingress rechaza los repetidos."""
    timestamp = str(int(ahora if ahora is not None else time.time()))
    nonce = nonce or str(uuid.uuid4())
    return {
        "Content-Type": "application/json",
        "X-Brujula-Timestamp": timestamp,
        "X-Brujula-Nonce": nonce,
        "X-Brujula-Signature": firmar(secret, timestamp, nonce, raw_body),
    }
