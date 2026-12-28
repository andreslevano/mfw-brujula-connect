/**
 * Campos de cada tipo de sistema en la consola (plan, PR 10). La validación de verdad la hace el servidor con el
 * `config` del tipo y el plugin; esto solo dice qué pedir y cómo llamarlo. Un tipo sin entrada aquí no se puede
 * añadir desde la consola.
 */
export interface FieldSpec {
  name: string;
  label: string;
  hint?: string;
  type?: 'url' | 'text' | 'password';
}

export interface SystemForm {
  /** Configuración: se guarda en el sistema y se puede ver. */
  config: FieldSpec[];
  /** Credencial: va a Secret Manager y no se vuelve a mostrar. */
  credential: FieldSpec[];
  /** Ayuda para conseguir la credencial. */
  howTo: string;
}

const url = (hint: string): FieldSpec => ({ name: 'url', label: 'URL', hint, type: 'url' });

export const SYSTEM_FORMS: Readonly<Record<string, SystemForm>> = {
  'odoo-19': {
    config: [
      url('La dirección de tu Odoo 19, con https, que sirva una sola base de datos. Por ejemplo, https://erp.miempresa.com. El módulo de Brújula necesita Odoo.sh o una instalación propia: en Odoo Online no se puede instalar.'),
      { name: 'service_user', label: 'Usuario de servicio', hint: 'El login de un usuario interno solo para Brújula, sin permisos de administrador. Necesita lectura en productos, contactos, listas de materiales y almacenes, y escritura en productos si recibe resultados (Brújula solo escribe campos x_brujula_*).' },
    ],
    credential: [{ name: 'api_key', label: 'Clave de API', type: 'password', hint: 'En Odoo: Preferencias del usuario de servicio → Seguridad de la cuenta → Nueva clave de API.' }],
    howTo: 'Crea la clave de API con el usuario de servicio: Odoo sabe por la clave quién llama. Para que Brújula la rote sola, activa en Odoo el parámetro del sistema base.enable_programmatic_api_keys.',
  },
  avocat: {
    config: [url('La URL base de la API de Avocat que te dio el fabricante.')],
    credential: [
      { name: 'client_id', label: 'Client ID' },
      { name: 'client_secret', label: 'Client secret', type: 'password' },
    ],
    howTo: 'Son las credenciales OAuth 2.0 (client credentials) que da Avocat para la integración.',
  },
  norte: {
    config: [url('La URL base de la API de Norte que te dio el fabricante.')],
    credential: [
      { name: 'client_id', label: 'Client ID' },
      { name: 'client_secret', label: 'Client secret', type: 'password' },
    ],
    howTo: 'Son las credenciales OAuth 2.0 (client credentials) que da Norte para la integración.',
  },
};
