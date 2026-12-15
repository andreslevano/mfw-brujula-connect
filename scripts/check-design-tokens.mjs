#!/usr/bin/env node
// Guardia del design system (adaptada de Avocat): falla si entran colores en crudo, paletas por defecto,
// tamaños arbitrarios, emojis como iconos o un foco eliminado en la consola. Sin línea base: parte de cero.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const SRC = join(root, 'apps/console/src');
// Ficheros generados desde tokens.json.
const ALLOW = new Set(['apps/console/src/lib/tokens.ts', 'apps/console/src/styles/globals.css']);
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
  ['emoji', /\p{Extended_Pictographic}/gu, 'Emoji: usa un icono de lucide-react'],
  ['outline-none', /\boutline-none\b/g, 'No se puede quitar el foco visible'],
];

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : /\.(tsx?|css)$/.test(e.name) ? [join(dir, e.name)] : [],
  );

let count = 0;
const files = walk(SRC).filter((f) => !ALLOW.has(relative(root, f)));
for (const file of files) {
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      for (const [id, re, msg] of RULES) {
        for (const m of line.matchAll(re)) {
          count++;
          console.error(`✖ ${relative(root, file)}:${i + 1} ${id} "${m[0]}": ${msg}`);
        }
      }
    });
}
console.log(`lint de tokens: ${count} infracciones en ${files.length} ficheros`);
process.exit(count ? 1 : 0);
