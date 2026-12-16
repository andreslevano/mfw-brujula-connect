/**
 * Logo de Brújula según la guía del export (design-system/v1/claude-design/logo.md).
 * Los PNG no tienen vector: nunca se muestran a más de la mitad de su tamaño en píxeles (ADR 0022).
 */
import clsx from 'clsx';
import { BRAND_FILES, displaySize } from './brand-files';

/**
 * Lockup de interfaz: escudo + filete `hielo` + BRÚJULA en Cinzel + CONNECT (sin tagline).
 * `nav` va sobre el marino de la navegación, con el escudo negativo. Escudo de 32 px como mínimo.
 */
export function Lockup({ tone = 'light', shield = 40, className }: { tone?: 'light' | 'nav'; shield?: 32 | 40; className?: string }) {
  const file = tone === 'nav' ? 'escudoNegativo' : 'escudo';
  const { width, height } = displaySize(file, { height: shield });
  // Área de respeto: ¼ de la altura del escudo alrededor de todo el lockup.
  const clear = shield / 4;
  return (
    <span className={clsx('inline-flex items-center gap-3', className)} style={{ padding: clear }} data-lockup>
      {/* <img> y no next/image: sin optimizador de imágenes (ADR 0020). */}
      <img src={BRAND_FILES[file].src} width={width} height={height} alt="Brújula Connect" />
      <span aria-hidden className="w-px self-stretch bg-brand-rule" />
      <span aria-hidden className="grid gap-1">
        <b className={clsx('font-wordmark font-bold leading-none tracking-[0.05em]', tone === 'nav' ? 'text-nav-text' : 'text-text')} style={{ fontSize: Math.round(shield * 0.42) }}>
          BRÚJULA
        </b>
        <span className={clsx('font-sans text-label uppercase tracking-[0.3em]', tone === 'nav' ? 'text-nav-muted' : 'text-link')}>Connect</span>
      </span>
    </span>
  );
}

/**
 * Logo completo con "MOBILITY FOR WORK". Desde la v1.4 Brújula es una plataforma de MAD Cloud y no se nombra a MFW en
 * páginas públicas: login, invitación y web usan `Lockup`. Se conserva para una portada propia de MFW, si la hubiera.
 * 240 px de ancho como mínimo.
 */
export function LockupHorizontal({ width = 280 }: { width?: number }) {
  const size = displaySize('lockupHorizontal', { width: Math.max(240, width) });
  return <img src={BRAND_FILES.lockupHorizontal.src} {...size} alt="Brújula, MobilityForWork" style={{ margin: size.height / 4 }} />;
}
