#!/usr/bin/env node
// Guardia del design system (adaptada de Avocat): falla si entran colores en crudo, paletas por defecto,
// tamaños arbitrarios, emojis como iconos o un foco eliminado en la consola. Sin línea base: parte de cero.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const SRC = join(root, 'apps/console/src');
// Ficheros generados desde tokens.json.
const ALLOW = new Set(['apps/console/src/lib/tokens.ts', 'apps/console/src/styles/globals.css', 'apps/console/src/components/ui/icons.ts']);
/** Ficheros que pueden usar los colores de módulo y de IA. */
const MODULE_COLOR_FILES = /components\/ui\/(?:prod|ai-proposal)\.tsx$/;
/** Paleta de partida retirada (ADR 0022). Se busca en todo el código, no solo en la consola. */
const OLD_PALETTE = /#(?:00463c|e6f5c8)\b/gi;
/**
 * Coral en crudo. El token `alert` del export sí se usa (acento de alerta, de fondo con `text-on-alert`);
 * lo que no puede aparecer es su valor escrito a mano. Solo lo llevan el export y los ficheros generados.
 */
const RAW_CORAL = /#(?:ff6f59)\b/gi;
const CORAL_SOURCES = /^(?:design-system\/v1\/claude-design\/|apps\/console\/src\/(?:lib\/tokens\.ts|styles\/globals\.css)$)/;
const CODE_DIRS = ['apps/console/src', 'apps/console/public', 'packages', 'services', 'scripts', 'dev', 'design-system'];
const PREFIX = '(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide|placeholder|accent|caret|decoration|shadow)';
const RULES = [
  ['raw-hex', /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b(?![\w-])/g, 'Color hex en crudo: usa una clase de rol'],
  ['raw-color-fn', /\b(?:rgba?|hsla?|oklch)\(/g, 'Función de color en crudo: usa una clase de rol'],
  ['arbitrary-color', new RegExp(`\\b${PREFIX}-\\[(?:#|rgb|hsl|color:)[^\\]]*\\]`, 'g'), 'Color arbitrario de Tailwind'],
  [
    'tw-default-color',
    new RegExp(
      `\\b${PREFIX}-(?:(?:red|green|yellow|blue|emerald|orange|gray|slate|zinc|neutral|stone|amber|lime|teal|cyan|sky|indigo|violet|purple|fuchsia|pink|rose)-\\d{2,3}|white|black)\\b`,
      'g',
    ),
    'Paleta por defecto de Tailwind: usa un rol',
  ],
  ['arbitrary-text-size', /\btext-\[\d+(?:\.\d+)?(?:px|rem|em)\]|\btext-(?:xs|sm|base|lg|xl|\dxl)\b/g, 'Tamaño de texto fuera del sistema'],
  ['raw-font', /\b(?:Times New Roman|Arial|Helvetica|Roboto)\b/g, 'Tipografía fuera del sistema'],
  ['emoji', /\p{Extended_Pictographic}/gu, 'Emoji: usa un icono del set (components/ui/icon)'],
  ['lucide', /from ['"]lucide-react['"]/g, 'lucide-react está retirado (ADR 0022): usa components/ui/icon'],
  ['coral-text', /\btext-alert\b/g, '`coral` nunca como texto: va de fondo con su cifra en `text-on-alert`'],
  ['module-color', /\b(?:bg|text|border)-(?:norte|sur|ia)(?:-subtle)?\b/g, '`norte`, `sur` e `ia` solo en identidad de módulo y propuestas de IA'],
  ['outline-none', /\boutline-none\b/g, 'No se puede quitar el foco visible'],
  // `bg-alert` sin `text-on-alert` en la misma línea: el texto sobre coral tiene su par en el export.
  ['alert-pair', /\bbg-alert\b(?![^\n]*\btext-on-alert\b)(?<![^\n]*\btext-on-alert\b[^\n]*)/g, '`bg-alert` siempre con `text-on-alert`'],
];

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : /\.(tsx?|css)$/.test(e.name) ? [join(dir, e.name)] : [],
  );

const walkAll = (dir) => {
  try {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : walkAll(join(dir, e.name))) : [join(dir, e.name)]));
  } catch {
    return [];
  }
};

let count = 0;
const files = walk(SRC).filter((f) => !ALLOW.has(relative(root, f)));
for (const file of files) {
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      for (const [id, re, msg] of RULES) {
        if (id === 'module-color' && MODULE_COLOR_FILES.test(file)) continue;
        for (const m of line.matchAll(re)) {
          count++;
          console.error(`✖ ${relative(root, file)}:${i + 1} ${id} "${m[0]}": ${msg}`);
        }
      }
    });
}
const code = CODE_DIRS.flatMap((d) => walkAll(join(root, d))).filter((f) => !f.includes('node_modules') && /\.(m?[jt]sx?|css|json)$/.test(f));
for (const file of code) {
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      for (const m of line.matchAll(OLD_PALETTE)) {
        count++;
        console.error(`✖ ${relative(root, file)}:${i + 1} old-palette "${m[0]}": paleta de partida retirada (ADR 0022)`);
      }
      if (CORAL_SOURCES.test(relative(root, file))) return;
      for (const m of line.matchAll(RAW_CORAL)) {
        count++;
        console.error(`✖ ${relative(root, file)}:${i + 1} raw-coral "${m[0]}": coral en crudo; usa el token \`alert\` (bg-alert con text-on-alert)`);
      }
    });
}
console.log(`lint de tokens: ${count} infracciones en ${files.length} ficheros`);
process.exit(count ? 1 : 0);
