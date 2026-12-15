#!/usr/bin/env node
// Genera los ficheros derivados de design-system/v1/tokens.json.
// Con --check no escribe: falla si alguno no está al día o si hay un texto por debajo de 13 px.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const t = JSON.parse(readFileSync(resolve(root, 'design-system/v1/tokens.json'), 'utf8'));
const NOTE = 'GENERADO por scripts/build-tokens.mjs desde design-system/v1/tokens.json. No editar a mano.';

const roles = Object.keys(t.color.light);
const missing = roles.filter((r) => !t.color.dark[r]).concat(Object.keys(t.color.dark).filter((r) => !t.color.light[r]));
if (missing.length) fail(`Roles sin pareja en los dos temas: ${missing.join(', ')}`);
for (const [name, [size]] of Object.entries(t.text)) if (parseFloat(size) < 13) fail(`text.${name} mide menos de 13 px`);

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');
const vars = (theme, pad) => roles.map((r) => `${pad}--c-${r}: ${rgb(t.color[theme][r])};`).join('\n');

const css = `/* ${NOTE} */
@tailwind base;
@tailwind components;
@tailwind utilities;

:root {
  color-scheme: light;
${vars('light', '  ')}
}
:root[data-theme='dark'] {
  color-scheme: dark;
${vars('dark', '  ')}
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) {
    color-scheme: dark;
${vars('dark', '    ')}
  }
}

@layer base {
  html {
    @apply bg-bg text-text font-sans text-body;
  }
  h1, h2, h3 {
    @apply font-display font-bold tracking-tight;
    text-wrap: balance;
  }
  :focus-visible {
    outline: 3px solid rgb(var(--c-focus));
    outline-offset: 2px;
  }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation: none !important;
      transition: none !important;
    }
  }
}
`;

const json = (v) => JSON.stringify(v, null, 2);
const indent = (s) => s.replace(/\n/g, '\n    ');
const tailwind = `// ${NOTE}
import type { Config } from 'tailwindcss';

// \`colors\` sustituye a la paleta por defecto de Tailwind: \`bg-red-500\` no compila a nada.
export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    colors: ${indent(json({ transparent: 'transparent', current: 'currentColor', ...Object.fromEntries(roles.map((r) => [r, `rgb(var(--c-${r}) / <alpha-value>)`])) }))},
    fontFamily: ${indent(json(t.font))},
    fontSize: ${indent(json(Object.fromEntries(Object.entries(t.text).map(([k, [s, l]]) => [k, [s, { lineHeight: l }]]))))},
    borderRadius: ${indent(json({ none: '0', ...t.radius }))},
    boxShadow: ${indent(json(t.shadow))},
    zIndex: ${indent(json({ 0: '0', ...t.z }))},
    extend: {},
  },
  plugins: [],
} satisfies Config;
`;

const ts = `// ${NOTE}
export const themes = ${json(t.color)} as const;
export type ThemeName = keyof typeof themes;
export type ColorRole = keyof (typeof themes)['light'];
`;

const outputs = {
  'apps/console/src/styles/globals.css': css,
  'apps/console/tailwind.config.ts': tailwind,
  'apps/console/src/lib/tokens.ts': ts,
};
const check = process.argv.includes('--check');
for (const [file, content] of Object.entries(outputs)) {
  const path = resolve(root, file);
  if (check) {
    let current = '';
    try {
      current = readFileSync(path, 'utf8');
    } catch {
      /* no existe: se informa abajo */
    }
    if (current !== content) fail(`${file} no está al día: ejecuta "npm run tokens"`);
  } else {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    console.log(`generado ${file}`);
  }
}

function fail(message) {
  console.error(`✖ ${message}`);
  process.exit(1);
}
