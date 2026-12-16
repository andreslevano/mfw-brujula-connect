import { createElement } from 'react';
import { ICONS, type IconName } from './icons';

export type { IconName };

/**
 * Icono del set propio (design system, §Iconografía): 20 px por defecto, 16 en botones pequeños y etiquetas.
 * Acompaña al texto y se oculta a los lectores de pantalla; si va solo, `label` es obligatorio.
 */
export function Icon({ name, size = 20, label, className }: { name: IconName; size?: 16 | 20 | 24; label?: string; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ? `shrink-0 ${className}` : 'shrink-0'}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {ICONS[name].map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs }))}
    </svg>
  );
}
