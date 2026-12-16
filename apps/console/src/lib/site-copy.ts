/**
 * Textos de la web pública y del acceso, en español e inglés, con la misma estructura en los dos.
 * Brújula Connect es una plataforma de integración de MAD Cloud (v1.4). Reglas:
 * - Sin nombres de clientes: solo se añaden referencias con permiso escrito.
 * - Sin superlativos, cifras inventadas, precios ni plazos.
 * - Lo que se anuncia como disponible sale del catálogo (`@brujula/shared/catalog`), nunca de aquí.
 * - El acceso es por invitación (ADR 0025); la unión por dominio, solo con `SITE_FLAGS.domainJoin`.
 */
export type Lang = 'es' | 'en';

export const SITE_PATH: Record<Lang, { home: string; access: string; login: string }> = {
  es: { home: '/', access: '/#start', login: '/login' },
  en: { home: '/en', access: '/en#start', login: '/login?lang=en' },
};

/** Contacto para pedir una demo. Va en la web pública a petición de MAD Cloud. */
const DEMO_EMAIL = 'andres.levano@madcloudconsulting.com';
const mailto = (subject: string): string => `mailto:${DEMO_EMAIL}?subject=${encodeURIComponent(subject)}`;

export const COPY = {
  es: {
    meta: {
      title: 'Brújula Connect · Plataforma de integración',
      description:
        'Conecta un sistema de origen con todos tus sistemas de destino. Brújula valida los datos antes de entregarlos, devuelve los resultados al origen y deja rastro de cada movimiento. Operada por MAD Cloud.',
      locale: 'es_ES',
    },
    nav: { what: 'Qué hace', how: 'Cómo funciona', systems: 'Sistemas', security: 'Seguridad', start: 'Cómo acceder', login: 'Entrar', demo: 'Solicitar una demo', other: 'English', skip: 'Saltar al contenido', menu: 'Secciones' },
    hero: {
      eyebrow: 'Plataforma de integración',
      title: 'Un origen, todos tus destinos. Datos validados y con rastro',
      lead: 'Brújula Connect lleva los datos de tu sistema de origen (Odoo, SAP, Oracle, Dynamics…) a cada sistema que usas. Los valida antes de entregarlos, devuelve los resultados al origen y deja rastro de cada movimiento. Cada empresa configura sus propias conexiones.',
      demo: 'Solicitar una demo',
      demoHref: mailto('Demo de Brújula Connect'),
      login: 'Entrar',
      note: 'El acceso es por invitación: no hay registro público.',
    },
    what: {
      title: 'Qué hace',
      intro: 'Seis capacidades, las mismas para cualquier origen y cualquier destino.',
      items: [
        { title: 'Conecta tu origen', body: 'Conectas tu sistema de origen una vez. Su credencial se guarda cifrada y puedes rotarla o revocarla cuando quieras.' },
        { title: 'Mapea y valida', body: 'Defines cómo encajan tus campos con el modelo común. Cada registro pasa reglas de calidad antes de salir; el que no las cumple queda en cuarentena, con el motivo.' },
        { title: 'Entrega a cada destino por separado', body: 'Cada destino recibe solo los campos que necesita. Si uno no responde, los demás siguen y el que falla se reintenta.' },
        { title: 'Devuelve los resultados', body: 'Lo que calculan los destinos vuelve a tu origen, en campos reservados para Brújula: los tuyos no se tocan.' },
        { title: 'Traza todo', body: 'Cada evento queda registrado con su recorrido, del origen a cada destino y de vuelta.' },
        { title: 'Versiona y vuelve atrás', body: 'Cada cambio de configuración es una versión nueva. Puedes compararla con la anterior y volver a ella.' },
      ],
    },
    how: {
      title: 'Cómo funciona',
      intro: 'Los mismos pasos que sigues en la consola.',
      steps: [
        { title: 'Añade el origen', body: 'Conecta tu sistema de origen y prueba la conexión.' },
        { title: 'Añade los destinos', body: 'Elige en el catálogo los sistemas que recibirán los datos.' },
        { title: 'Mapea y valida', body: 'Revisa el mapping de cada destino y las reglas de calidad. La IA puede proponer un mapping; decide siempre una persona.' },
        { title: 'Prueba y publica', body: 'Un ensayo te enseña qué saldría, sin entregar nada. Después publicas la versión.' },
        { title: 'Supervisa', body: 'Estado de cada destino, registros en cuarentena y la traza de cada registro.' },
      ],
    },
    systems: {
      title: 'Sistemas',
      intro: 'Solo se puede publicar una conexión con sistemas disponibles. Los demás se pueden añadir a un borrador para dejar constancia.',
      available: 'Disponible',
      soon: 'Próximamente',
      roles: { origen: 'Origen', destino: 'Destino' },
      status: { WAITING_API: 'Esperando su API', PLANNED: 'Previsto' },
      trademark: 'Los nombres de otros sistemas son marcas de sus dueños.',
    },
    security: {
      title: 'Seguridad',
      intro: 'Operada por MAD Cloud.',
      items: [
        'Alojada en la Unión Europea, en Google Cloud (Madrid, europe-southwest1).',
        'Las credenciales de tus sistemas se guardan cifradas y no se muestran nunca: ni en la consola ni en los registros.',
        'Los datos de cada empresa están aislados: cada paso comprueba a qué empresa pertenece cada evento.',
        'Cada aviso entrante va firmado, con una ventana de 5 minutos y sin posibilidad de repetirlo.',
        'Auditoría: cada movimiento de datos queda registrado con su recorrido y, si lo lanza una persona, con quién.',
        'Sin contraseñas: entras con un enlace de un solo uso que te llega por email.',
      ],
    },
    start: {
      title: 'Cómo acceder',
      steps: [
        'El administrador de tu empresa en Brújula, o MAD Cloud, te invita: te llega un enlace personal para tu email.',
        'Al abrirlo, recibes en ese email un enlace de acceso de un solo uso.',
        'Entras con él, sin contraseña.',
      ],
      domain: 'Si tu empresa ha verificado su dominio, puedes unirte con tu email de empresa como lector. Tu administrador puede darte después otro rol.',
      note: 'No hay registro público. Si tu empresa todavía no usa Brújula, solicita una demo.',
      demo: 'Solicitar una demo',
      login: 'Entrar',
    },
    footer: 'Brújula Connect es una plataforma de integración operada por MAD Cloud.',

    login: {
      console: 'Entra en Brújula',
      portal: 'Entra en tu portal',
      noAccount: '¿No tienes cuenta?',
      access: 'El acceso es por invitación',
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
        totpTitle: 'Código de verificación',
        totpHelp: 'Escribe el código de 6 cifras de tu app de autenticación.',
        totpWrong: 'El código no es correcto o ha caducado. Prueba con el siguiente.',
        enrollTitle: 'Activa el segundo factor',
        enrollIntro: 'Las cuentas de plataforma entran con el enlace y un código de una app de autenticación (Google Authenticator, 1Password, Authy…). Añade esta clave en la app:',
        enrollKey: 'Clave',
        enrollOpen: 'Abrir en la app de este dispositivo',
        enrollCode: 'Código que muestra la app',
        enrollConfirm: 'Activar',
        enrollDone: 'Segundo factor activado. Pide un enlace nuevo y entra con él y con el código de la app.',
      },
    },
  },
  en: {
    meta: {
      title: 'Brújula Connect · Integration platform',
      description:
        'Connect one source system to every target system you use. Brújula validates data before delivery, returns results to the source and keeps a trail of every move. Operated by MAD Cloud.',
      locale: 'en_GB',
    },
    nav: { what: 'What it does', how: 'How it works', systems: 'Systems', security: 'Security', start: 'How to get access', login: 'Sign in', demo: 'Request a demo', other: 'Español', skip: 'Skip to content', menu: 'Sections' },
    hero: {
      eyebrow: 'Integration platform',
      title: 'One source, every destination. Validated, traceable data',
      lead: 'Brújula Connect takes the data in your source system (Odoo, SAP, Oracle, Dynamics…) to every system you use. It validates the data before delivery, returns results to the source and keeps a trail of every move. Each company configures its own connections.',
      demo: 'Request a demo',
      demoHref: mailto('Brújula Connect demo'),
      login: 'Sign in',
      note: 'Access is by invitation: there is no public sign-up.',
    },
    what: {
      title: 'What it does',
      intro: 'Six capabilities, the same for any source and any target.',
      items: [
        { title: 'Connect your source', body: 'You connect your source system once. Its credential is stored encrypted, and you can rotate or revoke it whenever you want.' },
        { title: 'Map and validate', body: 'You define how your fields match the common model. Every record passes quality rules before it leaves; one that fails is quarantined, with the reason.' },
        { title: 'Deliver to each target separately', body: 'Each target receives only the fields it needs. If one doesn’t respond, the others carry on and the failing one is retried.' },
        { title: 'Return results', body: 'What the targets calculate comes back to your source, in fields reserved for Brújula: yours are never touched.' },
        { title: 'Trace everything', body: 'Every event is recorded with its path, from the source to each target and back.' },
        { title: 'Version and roll back', body: 'Every configuration change is a new version. You can compare it with the previous one and go back to it.' },
      ],
    },
    how: {
      title: 'How it works',
      intro: 'The same steps you follow in the console.',
      steps: [
        { title: 'Add the source', body: 'Connect your source system and test the connection.' },
        { title: 'Add the targets', body: 'Pick from the catalog the systems that will receive the data.' },
        { title: 'Map and validate', body: 'Review each target’s mapping and the quality rules. AI can suggest a mapping; a person always decides.' },
        { title: 'Dry-run and publish', body: 'A dry run shows what would be sent, without delivering anything. Then you publish the version.' },
        { title: 'Monitor', body: 'Status of each target, quarantined records and the trace of every record.' },
      ],
    },
    systems: {
      title: 'Systems',
      intro: 'A connection can only be published with available systems. The others can be added to a draft to record the intent.',
      available: 'Available',
      soon: 'Coming soon',
      roles: { origen: 'Source', destino: 'Target' },
      status: { WAITING_API: 'Waiting for its API', PLANNED: 'Planned' },
      trademark: 'Other system names are trademarks of their owners.',
    },
    security: {
      title: 'Security',
      intro: 'Operated by MAD Cloud.',
      items: [
        'Hosted in the European Union, on Google Cloud (Madrid, europe-southwest1).',
        'Your systems’ credentials are stored encrypted and are never shown: not in the console, not in the logs.',
        'Each company’s data is isolated: every step checks which company each event belongs to.',
        'Every incoming notification is signed, with a 5-minute window and no replays.',
        'Audit: every data movement is recorded with its path and, when a person starts it, who did.',
        'No passwords: you sign in with a one-time link sent to your email.',
      ],
    },
    start: {
      title: 'How to get access',
      steps: [
        'Your company’s Brújula admin, or MAD Cloud, invites you: you get a personal link for your email.',
        'When you open it, a one-time sign-in link is sent to that email.',
        'You sign in with it, no password.',
      ],
      domain: 'If your company has verified its domain, you can join with your work email as a viewer. Your admin can give you another role afterwards.',
      note: 'There is no public sign-up. If your company doesn’t use Brújula yet, request a demo.',
      demo: 'Request a demo',
      login: 'Sign in',
    },
    footer: 'Brújula Connect is an integration platform operated by MAD Cloud.',

    login: {
      console: 'Sign in to Brújula',
      portal: 'Sign in to your portal',
      noAccount: 'No account yet?',
      access: 'Access is by invitation',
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
        totpTitle: 'Verification code',
        totpHelp: 'Enter the 6-digit code from your authenticator app.',
        totpWrong: 'That code is wrong or has expired. Try the next one.',
        enrollTitle: 'Turn on the second factor',
        enrollIntro: 'Platform accounts sign in with the link and a code from an authenticator app (Google Authenticator, 1Password, Authy…). Add this key to the app:',
        enrollKey: 'Key',
        enrollOpen: 'Open in the app on this device',
        enrollCode: 'Code shown by the app',
        enrollConfirm: 'Turn on',
        enrollDone: 'Second factor on. Ask for a new link and sign in with it and the code from the app.',
      },
    },
  },
} as const;

export type LoginFormCopy = (typeof COPY)[Lang]['login']['form'];
export const langOf = (v: string | undefined): Lang => (v === 'en' ? 'en' : 'es');
