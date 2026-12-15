/**
 * Textos de la web comercial, del registro y de la cuenta pendiente, en español e inglés.
 * Lo que se afirma sale de docs/definicion/BRUJULA-DEFINICION.md: nada de precios, clientes ni plazos inventados.
 */
export type Lang = 'es' | 'en';

export const SITE_PATH: Record<Lang, { home: string; signup: string; login: string }> = {
  es: { home: '/', signup: '/registro', login: '/login' },
  en: { home: '/en', signup: '/en/registro', login: '/login?lang=en' },
};

export const COPY = {
  es: {
    meta: {
      title: 'Brújula Connect · Tu Odoo conectado con las soluciones de MFW',
      description: 'Hub de integración de MobilityForWork: conecta tu Odoo con Avocat, Norte, Sur, WM Suite y Manglai, valida cada registro y deja rastro de todo.',
    },
    nav: { what: 'Qué hace', offer: 'Qué incluye', scope: 'Alcance', security: 'Seguridad', login: 'Entrar', signup: 'Crear cuenta', other: 'English', theme: 'Cambiar tema', skip: 'Saltar al contenido', menu: 'Secciones' },
    hero: {
      eyebrow: 'Hub de integración de MobilityForWork',
      title: 'Tu Odoo, conectado con cada solución que contratas',
      lead: 'Brújula Connect lleva los datos de tu ERP a Avocat, Norte, Sur, WM Suite y Manglai, los valida antes de entregarlos, devuelve a tu Odoo los resultados y deja rastro de cada movimiento.',
      primary: 'Crear cuenta con tu código',
      secondary: 'Entrar',
      note: 'El acceso es por invitación: MFW te da un código de 4 cifras.',
    },
    what: {
      title: 'Qué hace',
      intro: 'Cinco flujos cubren la vida de un cliente, desde el alta hasta la baja.',
      flows: [
        { title: 'Alta', body: 'Cuando MFW te da de alta, Brújula crea tu cuenta en cada solución contratada y tu acceso al portal. Si una solución no responde, el alta sigue y se reintenta.' },
        { title: 'Dato maestro', body: 'Materiales, proveedores, listas de materiales y almacenes viajan de tu Odoo a cada solución, validados y solo con los campos que esa solución necesita.' },
        { title: 'Retorno de resultados', body: 'Lo que calculan las soluciones vuelve a tu Odoo, en campos propios de Brújula: nunca se tocan los tuyos.' },
        { title: 'Baja', body: 'Si dejas de usar una solución o te das de baja, el acceso se corta y tus datos dejan de fluir.' },
        { title: 'Carga inicial', body: 'Al conectar tu ERP, Brújula hace una primera carga y te da un informe de calidad: qué está listo y qué hay que corregir.' },
      ],
    },
    offer: {
      title: 'Qué incluye',
      items: [
        { title: 'Calidad en cada registro', body: 'Reglas automáticas antes de entregar nada. Lo que no las cumple queda en cuarentena, con el motivo, y se vuelve a procesar solo cuando lo corriges en Odoo.' },
        { title: 'Contratos de datos', body: 'Cada solución recibe solo los campos que necesita. Lo demás no sale de Brújula.' },
        { title: 'Portal para tu empresa', body: 'Conecta tu ERP, rota o revoca su clave cuando quieras y consulta la calidad de tus datos.' },
        { title: 'Trazabilidad completa', body: 'Cada evento queda registrado con su recorrido, de tu ERP a la solución y de vuelta.' },
        { title: 'Mapping asistido por IA', body: 'La IA propone cómo encajan tus campos con el modelo común. Solo propone: no corrige tus datos y siempre decide una persona.' },
        { title: 'Operación por MFW', body: 'Monitorización, reintentos automáticos y alertas al equipo de MFW cuando algo falla.' },
      ],
    },
    scope: {
      title: 'Alcance',
      inTitle: 'Incluido',
      in: [
        'Tu ERP Odoo 19 como origen de los datos.',
        'Las cinco soluciones del portafolio MFW: Avocat, Norte, Sur, WM Suite y Manglai.',
        'Datos maestros: materiales, proveedores, listas de materiales, almacenes y unidades de medida.',
        'Resultados de las soluciones de vuelta a tu Odoo.',
        'Altas, cambios y bajas de clientes desde el Odoo de MFW.',
      ],
      outTitle: 'Qué no es',
      out: [
        'Un ERP ni un gestor de datos maestros: no es dueño de tus datos, solo los traduce, valida, enruta y traza.',
        'Un data lake: tus datos pasan por Brújula; de ellos solo se guardan referencias, huellas (hashes) y el rastro de cada movimiento.',
        'Un gestor de permisos por usuario: el acceso se define por cliente.',
      ],
    },
    security: {
      title: 'Seguridad',
      items: [
        'Cada aviso va firmado, con una ventana de 5 minutos y sin posibilidad de repetirlo.',
        'La clave de tu ERP se guarda cifrada, caduca a los 90 días y puedes revocarla tú mismo.',
        'En tu Odoo solo se escribe en campos propios de Brújula (x_brujula_*).',
        'Alojado en la Unión Europea, en Google Cloud (Madrid).',
        'Sin contraseñas: entras con un enlace de un solo uso que te llega por email.',
      ],
    },
    start: {
      title: 'Cómo empezar',
      steps: ['MFW te da un código de invitación de 4 cifras.', 'Creas tu cuenta con tu email y ese código.', 'MFW activa tu acceso y ya puedes entrar.'],
      cta: 'Crear cuenta',
    },
    footer: 'Brújula Connect es el hub de integración de MobilityForWork (MFW), operado por MAD Cloud.',
    signup: {
      title: 'Crea tu cuenta',
      intro: 'Necesitas el código de invitación de 4 cifras que te ha dado MFW. Tu cuenta quedará pendiente hasta que MFW la active.',
      email: 'Email',
      code: 'Código de invitación',
      codeHint: '4 cifras.',
      submit: 'Crear cuenta',
      busy: 'Un momento…',
      sent: 'Listo. Te hemos enviado un enlace para entrar: ábrelo en este navegador. Verás tu cuenta como pendiente hasta que MFW la active.',
      local: 'Cuenta creada. En el entorno local no se envían emails: entra desde la página de acceso eligiendo tu usuario.',
      errors: {
        invalid_code: 'El código no es correcto.',
        invalid: 'Revisa el email y el código: el código son 4 cifras.',
        too_many: 'Demasiados intentos. Vuelve a probar dentro de una hora.',
        closed: 'El registro no está abierto ahora. Pide a MFW que lo active.',
        other: 'No se ha podido crear la cuenta. Inténtalo de nuevo en unos minutos.',
      },
      haveAccount: '¿Ya tienes cuenta?',
      login: 'Entrar',
      back: 'Volver al inicio',
    },
    login: {
      console: 'Entra en Brújula',
      portal: 'Entra en tu portal',
      noAccount: '¿No tienes cuenta?',
      signup: 'Créala con tu código de invitación',
      error: 'No se ha podido abrir la sesión. Pide un enlace nuevo.',
      form: {
        email: 'Email',
        confirm: 'Confirma tu email para terminar',
        send: 'Enviar enlace de acceso',
        enter: 'Entrar',
        busy: 'Un momento…',
        sent: 'Si tu email tiene acceso, recibirás un enlace de un solo uso para entrar. Ábrelo en este navegador.',
        expired: 'El enlace ya se ha usado o ha caducado. Pide uno nuevo.',
        disabled: 'El acceso por email no está configurado en esta instalación.',
      },
    },
  },
  en: {
    meta: {
      title: 'Brújula Connect · Your Odoo connected to the MFW solutions',
      description: 'MobilityForWork’s integration hub: connects your Odoo to Avocat, Norte, Sur, WM Suite and Manglai, validates every record and keeps a full trail.',
    },
    nav: { what: 'What it does', offer: 'What’s included', scope: 'Scope', security: 'Security', login: 'Sign in', signup: 'Create account', other: 'Español', theme: 'Switch theme', skip: 'Skip to content', menu: 'Sections' },
    hero: {
      eyebrow: 'MobilityForWork integration hub',
      title: 'Your Odoo, connected to every solution you subscribe to',
      lead: 'Brújula Connect takes the data in your ERP to Avocat, Norte, Sur, WM Suite and Manglai, validates it before delivery, brings the results back to your Odoo and keeps a trail of every move.',
      primary: 'Create an account with your code',
      secondary: 'Sign in',
      note: 'Access is by invitation: MFW gives you a 4-digit code.',
    },
    what: {
      title: 'What it does',
      intro: 'Five flows cover a customer’s whole lifecycle, from onboarding to offboarding.',
      flows: [
        { title: 'Onboarding', body: 'When MFW onboards you, Brújula creates your account in every solution you subscribe to, plus your portal access. If a solution is down, onboarding carries on and retries.' },
        { title: 'Master data', body: 'Materials, suppliers, bills of materials and warehouses flow from your Odoo to each solution, validated and with only the fields that solution needs.' },
        { title: 'Results back', body: 'What the solutions calculate comes back to your Odoo, in Brújula’s own fields: yours are never touched.' },
        { title: 'Offboarding', body: 'When you stop using a solution or leave, access is cut and your data stops flowing.' },
        { title: 'Initial load', body: 'When you connect your ERP, Brújula runs a first load and gives you a quality report: what’s ready and what needs fixing.' },
      ],
    },
    offer: {
      title: 'What’s included',
      items: [
        { title: 'Quality on every record', body: 'Automatic rules before anything is delivered. Records that fail are quarantined with the reason, and reprocessed on their own once you fix them in Odoo.' },
        { title: 'Data contracts', body: 'Each solution receives only the fields it needs. Nothing else leaves Brújula.' },
        { title: 'Portal for your company', body: 'Connect your ERP, rotate or revoke its key whenever you want and check the quality of your data.' },
        { title: 'Full traceability', body: 'Every event is recorded with its full path, from your ERP to the solution and back.' },
        { title: 'AI-assisted mapping', body: 'AI suggests how your fields match the common model. It only suggests: it never changes your data and a person always decides.' },
        { title: 'Run by MFW', body: 'Monitoring, automatic retries and alerts to the MFW team when something breaks.' },
      ],
    },
    scope: {
      title: 'Scope',
      inTitle: 'Included',
      in: [
        'Your Odoo 19 ERP as the source of data.',
        'The five solutions in the MFW portfolio: Avocat, Norte, Sur, WM Suite and Manglai.',
        'Master data: materials, suppliers, bills of materials, warehouses and units of measure.',
        'Results from the solutions back to your Odoo.',
        'Customer onboarding, changes and offboarding from MFW’s Odoo.',
      ],
      outTitle: 'What it is not',
      out: [
        'An ERP or a master data manager: it doesn’t own your data, it only translates, validates, routes and traces it.',
        'A data lake: your data passes through Brújula; all it keeps is references, fingerprints (hashes) and the trail of every move.',
        'A per-user permission manager: access is defined per customer.',
      ],
    },
    security: {
      title: 'Security',
      items: [
        'Every notification is signed, with a 5-minute window and no replays.',
        'Your ERP key is stored encrypted, expires after 90 days and you can revoke it yourself.',
        'In your Odoo it only writes to Brújula’s own fields (x_brujula_*).',
        'Hosted in the European Union, on Google Cloud (Madrid).',
        'No passwords: you sign in with a one-time link sent to your email.',
      ],
    },
    start: {
      title: 'How to get started',
      steps: ['MFW gives you a 4-digit invitation code.', 'You create your account with your email and that code.', 'MFW activates your access and you can sign in.'],
      cta: 'Create account',
    },
    footer: 'Brújula Connect is MobilityForWork’s (MFW) integration hub, operated by MAD Cloud.',
    signup: {
      title: 'Create your account',
      intro: 'You need the 4-digit invitation code MFW gave you. Your account stays pending until MFW activates it.',
      email: 'Email',
      code: 'Invitation code',
      codeHint: '4 digits.',
      submit: 'Create account',
      busy: 'One moment…',
      sent: 'Done. We’ve sent you a sign-in link: open it in this browser. Your account will show as pending until MFW activates it.',
      local: 'Account created. The local environment doesn’t send emails: sign in from the sign-in page by picking your user.',
      errors: {
        invalid_code: 'That code isn’t right.',
        invalid: 'Check the email and the code: the code is 4 digits.',
        too_many: 'Too many attempts. Try again in an hour.',
        closed: 'Sign-up isn’t open right now. Ask MFW to open it.',
        other: 'We couldn’t create the account. Try again in a few minutes.',
      },
      haveAccount: 'Already have an account?',
      login: 'Sign in',
      back: 'Back to home',
    },
    login: {
      console: 'Sign in to Brújula',
      portal: 'Sign in to your portal',
      noAccount: 'No account yet?',
      signup: 'Create one with your invitation code',
      error: 'We couldn’t open your session. Ask for a new link.',
      form: {
        email: 'Email',
        confirm: 'Confirm your email to finish',
        send: 'Send sign-in link',
        enter: 'Sign in',
        busy: 'One moment…',
        sent: 'If your email has access, you’ll get a one-time sign-in link. Open it in this browser.',
        expired: 'That link has already been used or has expired. Ask for a new one.',
        disabled: 'Email sign-in isn’t set up in this installation.',
      },
    },
  },
} as const;

export type LoginFormCopy = (typeof COPY)[Lang]['login']['form'];
export const langOf = (v: string | undefined): Lang => (v === 'en' ? 'en' : 'es');
