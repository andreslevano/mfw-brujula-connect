#!/usr/bin/env node
// Genera los ficheros derivados del export de Claude Design (design-system/v1/claude-design).
// Con --check no escribe: falla si alguno no está al día, si una copia de fuente o logo difiere del export
// o si un token del export se queda sin usar.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { Buffer } from 'node:buffer';

const root = resolve(import.meta.dirname, '..');
const SRC = 'design-system/v1/claude-design';
const t = JSON.parse(readFileSync(resolve(root, SRC, 'tokens.json'), 'utf8'));
const NOTE = `GENERADO por scripts/build-tokens.mjs desde ${SRC}/tokens.json. No editar a mano.`;

/**
 * Clase de rol que usan los componentes → token del export (README-INSTALL.md, paso 2).
 * Los nombres se traducen aquí y no en los componentes.
 */
const ROLES = {
  bg: 'bg',
  surface: 'bg',
  'surface-muted': 'bg-subtle',
  'surface-inverse': 'side',
  tint: 'tint',
  text: 'ink',
  'text-muted': 'ink-muted',
  'text-inverse': 'side-ink',
  border: 'line',
  'border-strong': 'line-strong',
  accent: 'tint',
  'on-accent': 'ink',
  link: 'azul',
  'action-primary': 'primary',
  'action-primary-hover': 'primary-hover',
  'on-action-primary': 'on-primary',
  nav: 'side',
  'nav-hover': 'side-hover',
  'nav-line': 'side-line',
  'nav-text': 'side-ink',
  'nav-muted': 'side-muted',
  'nav-active': 'activo',
  'on-nav-active': 'on-activo',
  alert: 'coral',
  'on-alert': 'on-coral',
  'success-text': 'ok',
  'success-subtle': 'ok-soft',
  'warning-text': 'warn',
  'warning-subtle': 'warn-soft',
  'danger-text': 'err',
  'danger-subtle': 'err-soft',
  'info-text': 'info',
  'info-subtle': 'info-soft',
  'neutral-text': 'neutral',
  'neutral-subtle': 'neutral-soft',
  norte: 'norte',
  'norte-subtle': 'norte-soft',
  sur: 'sur',
  'sur-subtle': 'sur-soft',
  ia: 'ia',
  'ia-subtle': 'ia-soft',
  'chart-bar': 'azul',
  'chart-muted': 'acero',
  'chart-peak': 'coral',
  'brand-rule': 'hielo',
  focus: 'focus',
  scrim: 'scrim',
};

/**
 * Familias. ADR 0022: Cinzel solo en el wordmark BRÚJULA; los estilos `display` y `page-title`, que el
 * export pone en Cinzel, van en Inter Tight.
 */
const FAMILY = { wordmark: 'display', heading: 'heading', sans: 'sans', mono: 'mono' };
const CINZEL_OVERRIDE = { family: 'heading', letterSpacing: '-0.01em' };
/** Solo de la consola: 16 px en campos para que Safari en iOS no amplíe al enfocar. */
const EXTRA_TEXT = { input: ['16px', { lineHeight: '24px' }] };
/** README del export: "En móvil page-title baja a 28 px". */
const MOBILE_PAGE_TITLE = { fontSize: '28px', lineHeight: '34px' };

// ── Comprobaciones del export ─────────────────────────────────────────────────────────────────
const themes = t.color.themes.map((x) => x.id);
if (themes.join() !== 'light,dark') fail(`Temas inesperados en el export: ${themes.join(', ')}`);
const token = Object.fromEntries(t.color.tokens.map((x) => [x.name, x.value]));
for (const [role, name] of Object.entries(ROLES)) if (!token[name]) fail(`El rol ${role} apunta a ${name}, que no existe en el export`);
const unused = Object.keys(token).filter((n) => !Object.values(ROLES).includes(n));
if (unused.length) fail(`Tokens del export sin rol: ${unused.join(', ')}. Añádelos a ROLES`);
const styles = t.type.groups.flatMap((g) => g.styles);
for (const s of styles) if (parseFloat(s.fontSize) < 13) fail(`El estilo ${s.name} mide menos de 13 px`);

// ── Colores ───────────────────────────────────────────────────────────────────────────────────
/** `#rrggbb` o `rgba(r,g,b,a)` → canales y alfa. */
function parse(value) {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) return { rgb: [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)), alpha: null };
  const fn = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(value);
  if (fn) return { rgb: fn.slice(1, 4).map(Number), alpha: fn[4] === undefined ? null : Number(fn[4]) };
  fail(`Color que no se entiende: ${value}`);
}
const roles = Object.keys(ROLES);
const translucent = new Set(roles.filter((r) => themes.some((th) => parse(token[ROLES[r]][th]).alpha !== null)));
const shadows = t.shadow.tokens.map((x) => [x.name.replace(/^shadow-/, ''), x.value]);

const vars = (theme, pad) =>
  [
    ...roles.map((r) => {
      const { rgb, alpha } = parse(token[ROLES[r]][theme]);
      return `${pad}--c-${r}: ${rgb.join(' ')};` + (translucent.has(r) ? ` --a-${r}: ${alpha ?? 1};` : '');
    }),
    ...shadows.map(([n, v]) => `${pad}--shadow-${n}: ${typeof v === 'string' ? v : v[theme]};`),
  ].join('\n');

// ── Tipografía, fuentes y escalas ─────────────────────────────────────────────────────────────
const families = Object.fromEntries(Object.entries(FAMILY).map(([k, from]) => [k, t.type.families[from]]));
const fontFiles = t.type.fonts.map((f) => ({ ...f, public: `/fonts/${basename(f.file)}` }));
const fontFaces = fontFiles
  .map(
    (f) => `@font-face {
  font-family: '${f.family}';
  src: url('${f.public}') format('woff2');
  font-weight: ${f.weight};
  font-style: normal;
  font-display: swap;
}`,
  )
  .join('\n');

const fontSize = {
  ...Object.fromEntries(
    styles.map((s) => {
      const cinzel = s.family === 'display';
      const letterSpacing = cinzel ? CINZEL_OVERRIDE.letterSpacing : s.letterSpacing;
      return [s.name, [s.fontSize, { lineHeight: s.lineHeight, fontWeight: String(s.fontWeight), ...(letterSpacing ? { letterSpacing } : {}) }]];
    }),
  ),
  ...EXTRA_TEXT,
};
const familyOf = Object.fromEntries(styles.map((s) => [s.name, s.family === 'display' ? CINZEL_OVERRIDE.family : s.family]));
const scale = (group, prefix) => Object.fromEntries(t[group].tokens.map((x) => [x.name.replace(prefix, ''), x.value]));
const radius = scale('radius', /^radius-/);
const z = scale('zIndex', /^z-/);
const size = scale('size', /^$/);
const border = scale('border', /^$/);

const css = `/* ${NOTE} */
@tailwind base;
@tailwind components;
@tailwind utilities;

${fontFaces}

/* Solo tema claro en la v1 (ADR 0022). El oscuro está generado: basta con poner data-theme="dark". */
:root,
:root[data-theme='light'] {
  color-scheme: light;
${vars('light', '  ')}
}
:root[data-theme='dark'] {
  color-scheme: dark;
${vars('dark', '  ')}
}

@layer base {
  html {
    @apply bg-bg font-sans text-body text-text;
  }
  h1 {
    @apply font-${familyOf['page-title']} text-page-title;
    text-wrap: balance;
  }
  h2 {
    @apply font-${familyOf['section-title']} text-section-title;
    text-wrap: balance;
  }
  h3 {
    @apply font-${familyOf.subsection} text-subsection;
  }
  code, kbd, samp {
    @apply font-mono;
  }
  @media (max-width: 639px) {
    h1, .text-page-title {
      font-size: ${MOBILE_PAGE_TITLE.fontSize};
      line-height: ${MOBILE_PAGE_TITLE.lineHeight};
    }
  }
  :focus-visible {
    outline: ${border['focus-width']} solid rgb(var(--c-focus));
    outline-offset: ${border['focus-offset']};
  }
  /* En la navegación el anillo es \`activo\`, que se ve sobre el marino. */
  .on-nav :focus-visible {
    outline-color: rgb(var(--c-nav-active));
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
const color = (r) => (translucent.has(r) ? `rgb(var(--c-${r}) / var(--a-${r}))` : `rgb(var(--c-${r}) / <alpha-value>)`);
const tailwind = `// ${NOTE}
import type { Config } from 'tailwindcss';

// \`colors\` sustituye a la paleta por defecto de Tailwind: \`bg-red-500\` no compila a nada.
export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    colors: ${indent(json({ transparent: 'transparent', current: 'currentColor', ...Object.fromEntries(roles.map((r) => [r, color(r)])) }))},
    fontFamily: ${indent(json(families))},
    fontSize: ${indent(json(fontSize))},
    borderRadius: ${indent(json({ none: '0', ...radius }))},
    boxShadow: ${indent(json({ none: 'none', ...Object.fromEntries(shadows.map(([n]) => [n, `var(--shadow-${n})`])) }))},
    zIndex: ${indent(json({ 0: '0', ...z }))},
    extend: {
      spacing: ${indent(indent(json({ touch: size['touch-target'], 'control-sm': size['control-sm'] })))},
      width: ${indent(indent(json({ nav: size['nav-width'], drawer: size['drawer-width'] })))},
      maxWidth: ${indent(indent(json({ content: size['content-max'] })))},
      outlineWidth: ${indent(indent(json({ focus: border['focus-width'] })))},
    },
  },
  plugins: [],
} satisfies Config;
`;

const resolved = (theme) => Object.fromEntries(roles.map((r) => [r, token[ROLES[r]][theme]]));
const ts = `// ${NOTE}
/** Valor de cada clase de rol en cada tema. */
export const themes = ${json({ light: resolved('light'), dark: resolved('dark') })} as const;
export type ThemeName = keyof typeof themes;
export type ColorRole = keyof (typeof themes)['light'];
/** Tema activo de la v1 (ADR 0022). */
export const ACTIVE_THEME: ThemeName = 'light';
/** Familia de cada estilo de texto, tras aplicar el ADR 0022. */
export const textFamily = ${json(familyOf)} as const;
/** Fuentes servidas por la propia app. */
export const fontFiles = ${json(fontFiles.map((f) => f.public))} as const;
`;

// ── Iconos: los trazados de components/bundle.js, como datos para el componente Icon ───────────
const bundle = readFileSync(resolve(root, SRC, 'components/bundle.js'), 'utf8');
const iconSource = /var ICONS=(\{.*?\});/.exec(bundle);
if (!iconSource) fail('No encuentro ICONS en components/bundle.js');
const icons = Object.fromEntries(
  Object.entries(JSON.parse(iconSource[1])).map(([name, svg]) => {
    const parts = [...svg.matchAll(/<(\w+)([^>]*?)\/?>/g)].map(([, tag, attrs]) => {
      if (!['path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse'].includes(tag)) fail(`Icono ${name}: etiqueta ${tag} no admitida`);
      return [tag, Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k.replace(/-(\w)/g, (_, c) => c.toUpperCase()), v]))];
    });
    return [name, parts];
  }),
);
const iconsTs = `// ${NOTE.replace('tokens.json', 'components/bundle.js')}
/** Set propio del design system: 24 × 24, trazo 1,5 px, sin relleno. */
export const ICONS = ${json(icons)} as const satisfies Record<string, readonly (readonly [string, Record<string, string>])[]>;
export type IconName = keyof typeof ICONS;
`;

// ── Copias binarias: fuentes y logos, sin modificar ──────────────────────────────────────────
const LOGOS = [
  'brujula-escudo.png',
  'brujula-escudo-negativo.png',
  'brujula-escudo-simplificado.png',
  'brujula-escudo-16.png',
  'brujula-escudo-32.png',
  'brujula-lockup-horizontal.png',
  'brujula-lockup-negativo.png',
];
const copies = {
  ...Object.fromEntries(fontFiles.map((f) => [`apps/console/public${f.public}`, `${SRC}/${f.file}`])),
  ...Object.fromEntries(LOGOS.map((l) => [`apps/console/public/brand/${l}`, `${SRC}/logos/${l}`])),
};

const outputs = {
  'apps/console/src/styles/globals.css': css,
  'apps/console/tailwind.config.ts': tailwind,
  'apps/console/src/lib/tokens.ts': ts,
  'apps/console/src/components/ui/icons.ts': iconsTs,
};
const check = process.argv.includes('--check');
const read = (path) => {
  try {
    return readFileSync(path);
  } catch {
    return null;
  }
};
for (const [file, content] of [...Object.entries(outputs), ...Object.entries(copies).map(([to, from]) => [to, readFileSync(resolve(root, from))])]) {
  const path = resolve(root, file);
  const expected = Buffer.isBuffer(content) ? content : Buffer.from(content);
  if (check) {
    const current = read(path);
    if (!current || !current.equals(expected)) fail(`${file} no está al día: ejecuta "npm run tokens"`);
  } else {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, expected);
    console.log(`generado ${file}`);
  }
}

function fail(message) {
  console.error(`✖ ${message}`);
  process.exit(1);
}
