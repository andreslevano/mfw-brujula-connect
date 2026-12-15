# Brújula Connector (Odoo 19)

Crea los campos `x_brujula_*` y envía a Brújula un aviso firmado cada vez que cambia un registro que le interesa. El aviso no lleva datos: solo modelo, id, fecha y acción.

## Instalar

1. Copia `brujula_connector/` en la carpeta de addons y actualiza la lista de aplicaciones.
2. Instala **Brújula Connector**.
3. En Ajustes > Brújula elige el tipo de instalación y pega la URL y el secreto:
   - **Odoo de un cliente**: los muestra el portal de Brújula, una sola vez, al conectar el ERP.
   - **Odoo de MobilityForWork**: `https://hooks.<dominio-mfw>/hooks/odoo-mfw` y el valor de `odoo-mfw-webhook-hmac`.
4. Crea un usuario de servicio con lectura en productos, contactos, almacenes y listas de materiales, y con escritura en productos. Genera su clave API. Brújula solo escribe campos `x_brujula_*`.

Para que Brújula rote la clave sin intervención, activa el parámetro del sistema `base.enable_programmatic_api_keys`.

## Cómo funciona

- El aviso se guarda en la misma transacción que el cambio (`brujula.aviso`) y lo envía un cron en cuanto se confirma. Guardar un registro nunca espera a Brújula.
- Si Brújula no responde se reintenta durante 24 horas. Estado y errores: Ajustes > Técnico > Estructura de la base de datos > Avisos a Brújula.
- Los cambios que solo tocan resultados de Brújula van marcados con `origin: "brujula"` para que no vuelvan a entrar.

## Probar

```bash
python3 -m unittest discover integrations/odoo/tests        # firma y reglas, sin Odoo
odoo-bin -d <bd> -i brujula_connector --test-tags /brujula_connector --stop-after-init   # en un Odoo 19 de pruebas
```
