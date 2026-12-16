import { createDb, IdpAdmin, loadRuntime, membersOf, MFW_CUSTOMER_ID, reserveIdentity, type CustomerRole, type Product } from '@brujula/shared';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { bootstrapPlatform } from '../scripts/lib/platform-bootstrap.js';
import { FAKE, local, type Ports } from './config.js';
import { SOLUTION_IDS, type Fakes } from './stack.js';

type Rec = { id: number } & Record<string, unknown>;

/** Propietario de la plataforma en local. En prd lo crea el workflow `bootstrap-plataforma`. */
export const PLATFORM_OWNER = 'propietario@plataforma.example';
/** El equipo de MobilityForWork, en el tenant de su cliente (ADR 0028). En prd llegan por invitación. */
export const STAFF: { email: string; role: CustomerRole }[] = [
  { email: 'admin@mfw.example', role: 'customer_admin' },
  { email: 'operador@mfw.example', role: 'customer_operator' },
  { email: 'auditor@mfw.example', role: 'customer_viewer' },
];

const CLIENTS: { id: number; name: string; vat: string; country: string; email: string; solutions: Product[]; erp: string; connect: boolean }[] = [
  { id: 101, name: 'Agrícola Los Andes S.A.', vat: '76000123-6', country: 'CL', email: 'admin@losandes.example', solutions: ['avocat', 'norte', 'sur'], erp: 'andes', connect: true },
  { id: 102, name: 'Envases Ibéricos S.L.', vat: 'B99000127', country: 'ES', email: 'admin@envasesib.example', solutions: ['norte', 'wm_suite'], erp: 'envases', connect: true },
  // Sin ERP conectado: sirve para recorrer el flujo E desde el portal.
  { id: 103, name: 'Café Altura S.A.C.', vat: '20600012348', country: 'PE', email: 'admin@cafealtura.example', solutions: ['avocat', 'manglai'], erp: 'cafe', connect: false },
];

const code = (p: string, n: number): string => `${p}-${String(n).padStart(4, '0')}`;

function erpData(db: string): Record<string, Rec[]> {
  const prefix = { andes: 'MAT-UVA', envases: 'MAT-ENV', cafe: 'MAT-CAF' }[db] ?? 'MAT';
  const products: Rec[] = Array.from({ length: { andes: 120, envases: 240, cafe: 60 }[db] ?? 50 }, (_, i) => ({
    id: i + 1,
    default_code: code(prefix, i + 1),
    name: `${{ andes: 'Uva de mesa', envases: 'Envase', cafe: 'Café verde' }[db] ?? 'Material'} ${i + 1}`,
    uom_id: [1, 'kg'],
    weight: Math.round((0.2 + (i % 17) * 0.35) * 100) / 100,
    categ_id: [1 + (i % 3), ['Materia prima', 'Producto terminado', 'Embalaje'][i % 3]],
    x_packaging_material: i % 2 ? 'PET' : 'Cartón',
    x_recycled_pct: (i * 7) % 100,
  }));
  const suppliers: Rec[] = Array.from({ length: 12 }, (_, i) => ({
    id: i + 1, ref: code('PRV', i + 1), name: `Proveedor ${i + 1}`, vat: 'B99000127', country_code: 'ES', supplier_rank: 1,
  }));
  // Errores a propósito, para que Cuarentena y Aparcados tengan contenido.
  if (db === 'andes') {
    Object.assign(suppliers[2] as Rec, { vat: '76000123-1', country_code: 'CL' });
    Object.assign(suppliers[5] as Rec, { country_code: false, name: 'Cooperativa sin país' });
  }
  if (db === 'envases') {
    for (const i of [41, 50, 56]) (products[i] as Rec).uom_id = [9, 'Unidad(es)'];
    (products[98] as Rec).weight = -2.5;
  }
  const line = (id: number, product: number, qty: number): Rec => ({ id, product_id: [product, ''], product_qty: qty, product_uom_id: [1, 'kg'] });
  return {
    'product.product': products,
    'res.partner': suppliers,
    'stock.warehouse': [{ id: 1, code: 'WH', name: 'Almacén principal', partner_id: [1, ''] }],
    'mrp.bom.line': [line(1, 3, 2), line(2, 4, 0.5), line(3, 42, 1)],
    'mrp.bom': [
      { id: 1, product_id: [1, ''], product_tmpl_id: [1, ''], bom_line_ids: [1, 2] },
      // En Envases, el material 42 está en cuarentena: la BOM queda aparcada hasta que se corrija.
      { id: 2, product_id: [2, ''], product_tmpl_id: [2, ''], bom_line_ids: [3] },
    ],
  };
}

/** Puebla la plataforma recorriendo los flujos reales: avisos firmados, altas, conexión del ERP y carga inicial. */
export async function seed(fakes: Fakes, ports: Ports): Promise<void> {
  const rt = loadRuntime();
  const db = createDb(rt);
  // Como en prd: el bootstrap crea el cliente MobilityForWork, su tenant y el propietario antes que nada (ADR 0032).
  const auth = getAuth(initializeApp({ projectId: rt.project }, 'seed'));
  await bootstrapPlatform(db, auth, new IdpAdmin(rt.project), { ownerEmail: PLATFORM_OWNER, deleteLegacy: false, log: () => undefined });
  const idp = (await db.customer(MFW_CUSTOMER_ID).get()).data()?.idp_tenant_id;
  if (!idp) throw new Error('El bootstrap no ha dejado tenant de MobilityForWork');
  const team = auth.tenantManager().authForTenant(idp);
  const now = new Date().toISOString();
  for (const u of STAFF) {
    const user = await team.createUser({ email: u.email, emailVerified: true });
    await team.setCustomUserClaims(user.uid, { role: u.role, customer_id: MFW_CUSTOMER_ID });
    await reserveIdentity(db, u.email, { level: 'cliente', customerId: MFW_CUSTOMER_ID });
    await membersOf(db, MFW_CUSTOMER_ID).doc(user.uid).set({ email: u.email, role: u.role, via: 'invitacion', status: 'activo', joined_at: now, updated_at: now, updated_by: 'seed' });
  }

  for (const c of CLIENTS) {
    fakes.odoo.createDb(c.erp, FAKE.erpKey(c.erp));
    for (const [model, records] of Object.entries(erpData(c.erp))) fakes.odoo.load(c.erp, model, records);
    await fakes.odoo.save('mfw', 'res.partner', {
      id: c.id, name: c.name, vat: c.vat, country_code: c.country, email: c.email, active: true,
      x_brujula_cliente: true, x_brujula_soluciones: c.solutions.map((s) => SOLUTION_IDS[s]),
    });
    const tenantId = await until(`alta de ${c.name}`, async () => {
      const t = (await db.tenants.where('odoo_mfw_partner_id', '==', c.id).get()).docs[0];
      if (!t) return null;
      const states = (await db.provisioning(t.id).get()).docs.map((d) => d.data().state);
      return states.length === c.solutions.length && states.every((s) => s === 'activo' || s === 'pendiente_manual') ? t.id : null;
    });
    if (!c.connect) continue;
    const res = await fetch(`${local(ports['erp-connector'])}/internal/tenants/${tenantId}/erp-connection`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ odoo_url: `${local(ports.odoo)}/${c.erp}`, service_user: 'brujula-service', api_key: FAKE.erpKey(c.erp), actor: 'seed' }),
    });
    if (!res.ok) throw new Error(`Conexión del ERP de ${c.name}: ${res.status}`);
    const { webhook_secret } = (await res.json()) as { webhook_secret: string };
    fakes.odoo.setWebhook(c.erp, { url: `${local(ports.ingress)}/hooks/erp/${tenantId}`, secret: webhook_secret });
    await until(`carga inicial de ${c.name}`, async () => (await db.initialLoads(tenantId).where('status', '==', 'completada').get()).size > 0);
    // Cambios del día a día (flujo B), para que haya latencias que mostrar.
    for (const id of [5, 6, 7]) {
      const p = fakes.odoo.get(c.erp, 'product.product', id);
      await fakes.odoo.save(c.erp, 'product.product', { ...p, id, weight: 9.5 + id });
    }
  }
  await db.fs.terminate();
}

async function until<T>(what: string, fn: () => Promise<T | null | false>): Promise<T> {
  const limit = Date.now() + 60_000;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > limit) throw new Error(`El seed no avanza: ${what}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}
