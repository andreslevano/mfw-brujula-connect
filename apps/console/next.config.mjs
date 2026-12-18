import { resolve } from 'node:path';

const headers = [
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'same-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
];

/** @type {import('next').NextConfig} */
export default {
  output: 'standalone',
  poweredByHeader: false,
  eslint: { ignoreDuringBuilds: true }, // ya lo hace `npm run lint` en la raíz
  // El optimizador de imágenes de Next 14 tiene avisos de seguridad y la consola no lo usa.
  images: { unoptimized: true },
  transpilePackages: ['@brujula/shared', '@brujula/canonical-model', '@brujula/config'],
  experimental: {
    outputFileTracingRoot: resolve(import.meta.dirname, '../..'),
    serverComponentsExternalPackages: [
      '@google-cloud/bigquery', '@google-cloud/firestore', '@google-cloud/pubsub', '@google-cloud/secret-manager',
      '@google-cloud/storage', 'fastify', 'firebase-admin', 'google-auth-library', 'pino',
    ],
  },
  webpack: (config) => {
    // Los paquetes del monorepo importan con extensión .js desde TypeScript.
    config.resolve.extensionAlias = { '.js': ['.ts', '.tsx', '.js'] };
    return config;
  },
  headers: async () => [{ source: '/:path*', headers }],
  // El registro con código se quitó (ADR 0025): los enlaces antiguos llevan a cómo conseguir acceso.
  redirects: async () => [
    { source: '/registro', destination: '/#start', permanent: true },
    { source: '/en/registro', destination: '/en#start', permanent: true },
    { source: '/pendiente', destination: '/login', permanent: false },
  ],
};
