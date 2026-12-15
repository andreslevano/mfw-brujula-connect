'use client';

import { SunMoon } from 'lucide-react';
import { buttonClass } from '../ui';

/** Sin elección guardada manda el tema del sistema. Va en localStorage: Hosting elimina las demás cookies. */
export function ThemeToggle({ label = 'Cambiar tema' }: { label?: string }) {
  const toggle = (): void => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try {
      localStorage.setItem('theme', root.dataset.theme);
    } catch {
      /* sin almacenamiento: vale solo para esta visita */
    }
  };
  return (
    <button type="button" onClick={toggle} className={buttonClass.secondary}>
      <SunMoon aria-hidden size={16} /> <span className="max-sm:sr-only">{label}</span>
    </button>
  );
}
