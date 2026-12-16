/**
 * Base de las URL absolutas de la web (canonical, Open Graph, enlaces de acceso). Sale del host de la petición: la web
 * responde en el dominio de Hosting y en el propio, y no debe apuntar a localhost.
 */
const KNOWN_HOST = /^[a-z0-9-]+(\.web\.app|\.firebaseapp\.com|\.madcloudconsulting\.com)$/;
const LOCAL_HOST = /^(127\.0\.0\.1|localhost)(:\d{2,5})?$/;

/** Solo dominios conocidos: una cabecera `Host` inventada no puede acabar en las URL canónicas ni en Open Graph. */
export function siteBase(host: string | null): URL {
  const h = (host ?? '').toLowerCase();
  if (LOCAL_HOST.test(h)) return new URL(`http://${h}`);
  if (KNOWN_HOST.test(h)) return new URL(`https://${h}`);
  return new URL(`https://${process.env.GOOGLE_CLOUD_PROJECT ?? 'brujula-mfw'}.web.app`);
}
