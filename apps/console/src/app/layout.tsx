import '@/styles/globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { ACTIVE_THEME } from '@/lib/tokens';

export const metadata: Metadata = {
  title: { default: 'Brújula Connect', template: '%s · Brújula Connect' },
  robots: { index: false, follow: false },
  // Favicon del export, tal cual: los PNG no son cuadrados y se declaran con su tamaño real (ADR 0022).
  icons: {
    icon: [
      { url: '/brand/brujula-escudo-16.png', sizes: '35x42', type: 'image/png' },
      { url: '/brand/brujula-escudo-32.png', sizes: '55x68', type: 'image/png' },
    ],
  },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, colorScheme: 'light' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es" data-theme={ACTIVE_THEME}>
      <head>
        <link rel="preload" href="/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/inter-tight-latin-wght-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body>{children}</body>
    </html>
  );
}
