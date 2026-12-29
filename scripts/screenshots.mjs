#!/usr/bin/env node
// Capturas y accesibilidad de todas las pantallas, contra el entorno local con la semilla (`npm run dev`).
// Solo datos falsos de la semilla: nunca se apunta a producción.
//
//   node scripts/screenshots.mjs --out capturas/despues [--base http://127.0.0.1:3000] [--strict]
//
// Por pantalla y ancho (1.280 y 390 px): captura, desbordamiento horizontal y axe-core (WCAG 2.2 A y AA).
// Escribe `informe.json` e `informe.md` en --out. Con --strict termina con error si hay infracciones
// serias o críticas, desbordamiento o errores en la consola del navegador.
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values: args } = parseArgs({
  options: { base: { type: 'string', default: 'http://127.0.0.1:3000' }, out: { type: 'string' }, strict: { type: 'boolean', default: false } },
});
if (!args.out) throw new Error('Falta --out');
const base = new URL(args.base);
if (!['127.0.0.1', 'localhost'].includes(base.hostname)) throw new Error('Solo contra el entorno local: --base debe ser 127.0.0.1 o localhost');
const out = resolve(args.out);
mkdirSync(out, { recursive: true });

const WIDTHS = [
  { name: 'escritorio', width: 1280, height: 850 },
  { name: 'movil', width: 390, height: 844 },
];
const PUBLIC = { web: '/', web_en: '/en', invitacion: '/invitacion', login: '/login', login_en: '/login?lang=en' };
const STAFF_PAGES = {
  resumen: '/resumen', clientes: '/clientes', flujos: '/flujos', cuarentena: '/cuarentena', entregas_fallidas: '/entregas-fallidas', modelo: '/modelo', contratos: '/contratos',
  sistemas: '/sistemas', sistema_nuevo: '/sistemas/nuevo?tipo=odoo-19', conexiones: '/conexiones', seguridad: '/seguridad', tareas: '/tareas', auditoria: '/auditoria', usuarios: '/usuarios', configuracion: '/configuracion', alta: '/alta',
  no_encontrada: '/clientes/tn_no-existe',
};
const CLIENT_TABS = ['', '?tab=erp', '?tab=datos', '?tab=usuarios', '?tab=historial'];

const browser = await chromium.launch();
const results = [];

/** Abre una sesión de la semilla con los botones de demo de /login. */
async function session(label) {
  const ctx = await browser.newContext({ viewport: WIDTHS[0], reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  if (label) {
    await page.goto(new URL('/login', base).href);
    await page.getByRole('button', { name: label }).first().click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  }
  return { ctx, page };
}

async function shoot(page, name, path) {
  const errors = [];
  const onError = (m) => m.type() === 'error' && errors.push(m.text());
  const onPageError = (e) => errors.push(String(e));
  page.on('console', onError);
  page.on('pageerror', onPageError);
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w.width, height: w.height });
    const res = await page.goto(new URL(path, base).href, { waitUntil: 'networkidle' });
    // eslint-disable-next-line no-undef -- se ejecuta en el navegador
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const file = `${name}-${w.name}.png`;
    await page.screenshot({ path: join(out, file), fullPage: true });
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    const violations = axe.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length }));
    const status = res?.status() ?? null;
    // En una página 404 el navegador avisa del propio 404: es lo esperado.
    const unexpected = errors.splice(0).filter((e) => !(status === 404 && /status of 404/.test(e)));
    results.push({ name, path, width: w.name, status, overflow, file, violations, errors: unexpected });
  }
  page.off('console', onError);
  page.off('pageerror', onPageError);
}

const anon = await session(null);
for (const [name, path] of Object.entries(PUBLIC)) await shoot(anon.page, name, path);

const platform = await session(/Propietario de la plataforma/);
await shoot(platform.page, 'plataforma', '/plataforma');
await shoot(platform.page, 'plataforma_conexiones', '/plataforma/conexiones');
await shoot(platform.page, 'plataforma_salud', '/plataforma/salud');
await shoot(platform.page, 'plataforma_accesos', '/plataforma/accesos');
await shoot(platform.page, 'plataforma_equipo', '/plataforma/equipo');

const staff = await session(/^Administrador · MobilityForWork/);
for (const [name, path] of Object.entries(STAFF_PAGES)) await shoot(staff.page, name, path);
// La ficha del primer cliente de la lista, con todas sus pestañas.
await staff.page.goto(new URL('/clientes', base).href);
const client = await staff.page.locator('a[href^="/clientes/tn_"]').first().getAttribute('href');
if (client) for (const tab of CLIENT_TABS) await shoot(staff.page, `ficha${tab.replace('?tab=', '_')}`, `${client}${tab}`);

const portal = await session(/Portal de /);
await shoot(portal.page, 'portal', '/portal');

await browser.close();

// ── Informe ──────────────────────────────────────────────────────────────────────────────────
const serious = (r) => r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
const failing = results.filter((r) => serious(r).length || r.overflow > 0 || r.errors.length || (r.status ?? 500) >= 500);
writeFileSync(join(out, 'informe.json'), JSON.stringify(results, null, 2));
const row = (r) =>
  `| ${r.name} | ${r.width} | ${r.status} | ${r.overflow > 0 ? `${r.overflow} px` : 'no'} | ${serious(r).map((v) => `${v.id} (${v.nodes})`).join(', ') || '—'} | ${r.violations.length - serious(r).length} | ${r.errors.length} |`;
const md = [
  `# Capturas y accesibilidad`,
  ``,
  `${results.length} capturas · ${failing.length} con problemas.`,
  ``,
  `| Pantalla | Ancho | HTTP | Desborda | axe serias o críticas | axe menores | Errores de consola |`,
  `| --- | --- | --- | --- | --- | --- | --- |`,
  ...results.map(row),
  ``,
].join('\n');
writeFileSync(join(out, 'informe.md'), md);
console.log(md);
if (args.strict && failing.length) {
  console.error(`✖ ${failing.length} capturas con problemas`);
  process.exit(1);
}
