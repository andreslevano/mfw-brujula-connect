{
    "name": "Brújula Connector",
    "summary": "Campos x_brujula_* y avisos firmados hacia Brújula Connect",
    "version": "19.0.1.0.0",
    "author": "MobilityForWork",
    "license": "LGPL-3",
    "category": "Technical",
    # Sin `mrp` ni `stock`: el mismo módulo se instala en el Odoo de MFW y en el del cliente.
    "depends": ["product", "base_setup"],
    "data": [
        "security/ir.model.access.csv",
        "data/brujula_solucion.xml",
        "data/ir_cron.xml",
        "views/res_config_settings.xml",
        "views/brujula_aviso.xml",
        "views/res_partner.xml",
        "views/product.xml",
    ],
    "installable": True,
}
