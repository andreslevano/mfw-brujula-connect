/**
 * Logos del export (design-system/v1/claude-design/logos), servidos desde /brand.
 * Los PNG no tienen vector: nunca se muestran a más de la mitad de su tamaño en píxeles (ADR 0022).
 */
/** Archivos servidos desde /brand y su tamaño en píxeles. */
export const BRAND_FILES = {
  escudo: { src: '/brand/brujula-escudo.png', w: 249, h: 313 },
  escudoNegativo: { src: '/brand/brujula-escudo-negativo.png', w: 97, h: 123 },
  lockupHorizontal: { src: '/brand/brujula-lockup-horizontal.png', w: 865, h: 313 },
} as const;

/** Tamaño en pantalla que respeta la regla de la mitad. Lanza si se pide más. */
export function displaySize(file: keyof typeof BRAND_FILES, by: { height: number } | { width: number }): { width: number; height: number } {
  const f = BRAND_FILES[file];
  const height = 'height' in by ? by.height : Math.round((by.width * f.h) / f.w);
  const width = 'width' in by ? by.width : Math.round((by.height * f.w) / f.h);
  if (width > f.w / 2 || height > f.h / 2) throw new Error(`${f.src}: ${width}×${height} supera la mitad de ${f.w}×${f.h}`);
  return { width, height };
}
