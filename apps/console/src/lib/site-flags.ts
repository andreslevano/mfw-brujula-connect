/**
 * Lo que la web pública solo anuncia cuando ya está desplegado. Se fija al construir la imagen; sin la variable, apagado.
 * - `domainJoin`: unión por dominio verificado (plan PR 4).
 */
export const SITE_FLAGS = {
  domainJoin: process.env.NEXT_PUBLIC_SITE_DOMAIN_JOIN === '1',
} as const;
