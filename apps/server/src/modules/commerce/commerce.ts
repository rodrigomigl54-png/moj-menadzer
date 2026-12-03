import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createHmac } from 'node:crypto';
import type { Db } from '../../db/pool.js';
import { withTenant, withGlobal } from '../../db/tenant.js';
import { parse, tenantOf, idParams, recentAuth, rateLimit } from '../../lib/http.js';
import { notFound, badRequest, conflict, unauthorized, AppError } from '../../lib/errors.js';
import { hmacSha256, safeEqualHex, sha256, randomToken } from '../../lib/crypto.js';
import { slugify, formatMoney } from '../../lib/text.js';
import { config } from '../../config.js';
import { audit } from '../audit.js';
import { registerExecutor, requestAction, type Tenant } from '../policy/gateway.js';
import { findOrCreateCustomer } from '../customers/customers.js';
import { recordConsent } from '../customers/consent.js';

// ───────────────────────── tokens (derived, never stored raw) ─────────────────────────
const derive = (purpose: string, id: string) => createHmac('sha256', config.masterKey).update(`${purpose}:${id}`).digest('base64url');
export const orderAccessToken = (orderId: string) => derive('order', orderId);
export const deliveryToken = (deliveryId: string) => `${deliveryId}.${derive('delivery', deliveryId)}`;
export function verifyOrderToken(orderId: string, token: string) {
  const expect = orderAccessToken(orderId);
  return token.length === expect.length && safeEqualHex(Buffer.from(expect).toString('hex'), Buffer.from(token).toString('hex'));
}

// ───────────────────────── order state machine ─────────────────────────
export const ORDER_STATUS_SR: Record<string, string> = {
  awaiting_payment: 'Čeka plaćanje', payment_failed: 'Plaćanje neuspešno', pending: 'Nova (plaćanje pouzećem)', paid: 'Plaćeno', processing: 'U pripremi',
  shipped: 'Poslato', ready_for_pickup: 'Spremno za preuzimanje', delivered: 'Isporučeno', fulfilled: 'Isporučeno (digitalno)', cancelled: 'Otkazano', refunded: 'Refundirano',
};
const TRANSITIONS: Record<string, string[]> = {
  awaiting_payment: ['cancelled'], payment_failed: ['cancelled', 'awaiting_payment'], pending: ['processing', 'cancelled'],
  paid: ['processing', 'fulfilled'], processing: ['shipped', 'ready_for_pickup', 'cancelled'], shipped: ['delivered'], ready_for_pickup: ['delivered'],
  delivered: [], fulfilled: [], cancelled: [], refunded: [],
};
export const canTransition = (from: string, to: string) => (TRANSITIONS[from] ?? []).includes(to);

async function setOrderStatus(db: Db, orderId: string, from: string, to: string, note: string) {
  await db.query('UPDATE orders SET status = $2, updated_at = now() WHERE id = $1', [orderId, to]);
  await db.query('INSERT INTO order_events(business_id, order_id, from_status, to_status, note) SELECT business_id, id, $2, $3, $4 FROM orders WHERE id = $1', [orderId, from, to, note]);
}

/** Inventory: reserve on order, convert to sale when paid/confirmed, release on cancel/failed payment. */
async function inventoryForOrder(db: Db, orderId: string, op: 'reserve' | 'sale' | 'release') {
  const lines = (await db.query(`SELECT l.product_id, l.qty FROM order_lines l JOIN products p ON p.id = l.product_id WHERE l.order_id = $1 AND p.kind = 'physical' AND p.track_inventory`, [orderId])).rows;
  for (const l of lines) {
    if (op === 'reserve') {
      const r = await db.query('UPDATE inventory_levels SET reserved = reserved + $2 WHERE product_id = $1 AND on_hand - reserved >= $2', [l.product_id, l.qty]);
      if (!r.rowCount) throw conflict('Nema dovoljno zaliha za jedan od proizvoda.');
    } else if (op === 'sale') {
      await db.query('UPDATE inventory_levels SET on_hand = on_hand - $2, reserved = reserved - $2 WHERE product_id = $1', [l.product_id, l.qty]);
    } else {
      await db.query('UPDATE inventory_levels SET reserved = greatest(reserved - $2, 0) WHERE product_id = $1', [l.product_id, l.qty]);
    }
    await db.query('INSERT INTO inventory_movements(business_id, product_id, kind, delta, reason, ref) SELECT business_id, $1, $2, $3, $4, $5 FROM products WHERE id = $1',
      [l.product_id, op, op === 'sale' ? -l.qty : op === 'reserve' ? 0 : 0, op === 'reserve' ? 'Rezervacija za narudžbinu' : op === 'sale' ? 'Prodaja' : 'Oslobađanje rezervacije', orderId]);
  }
}

async function createDigitalDeliveries(db: Db, orderId: string) {
  const lines = (await db.query("SELECT l.product_id FROM order_lines l JOIN products p ON p.id = l.product_id WHERE l.order_id = $1 AND p.kind = 'digital'", [orderId])).rows;
  for (const l of lines) {
    const id = (await db.query("INSERT INTO digital_deliveries(business_id, order_id, product_id, token_hash, expires_at) SELECT business_id, $1, $2, $3, now() + interval '72 hours' FROM orders WHERE id = $1 RETURNING id",
      [orderId, l.product_id, randomToken(16)])).rows[0].id;
    await db.query('UPDATE digital_deliveries SET token_hash = $2 WHERE id = $1', [id, sha256(deliveryToken(id))]);
  }
  return lines.length;
}

async function onPaid(db: Db, businessId: string, orderId: string, note: string) {
  const o = (await db.query('SELECT status FROM orders WHERE id = $1 FOR UPDATE', [orderId])).rows[0];
  if (o.status !== 'awaiting_payment' && o.status !== 'payment_failed') return;
  await inventoryForOrder(db, orderId, 'sale');
  await setOrderStatus(db, orderId, o.status, 'paid', note);
  const digital = await createDigitalDeliveries(db, orderId);
  const physical = (await db.query("SELECT count(*)::int AS n FROM order_lines l JOIN products p ON p.id = l.product_id WHERE l.order_id = $1 AND p.kind = 'physical'", [orderId])).rows[0].n;
  if (digital > 0 && physical === 0) await setOrderStatus(db, orderId, 'paid', 'fulfilled', 'Digitalni proizvodi su dostupni za preuzimanje.');
  await db.query("INSERT INTO events(business_id, type, data) VALUES ($1,'order.paid',$2)", [businessId, JSON.stringify({ orderId })]);
}

// ───────────────────────── executors ─────────────────────────
const productSchema = z.object({
  id: z.string().uuid().optional(), kind: z.enum(['physical', 'digital', 'service']), name: z.string().trim().min(1).max(160), slug: z.string().max(80).optional(),
  description: z.string().max(5000).default(''), priceMinor: z.number().int().min(0).max(1_000_000_000), currency: z.enum(['RSD', 'EUR']).default('RSD'),
  categoryId: z.string().uuid().nullable().optional(), status: z.enum(['draft', 'active', 'archived']).default('active'), sku: z.string().max(60).nullable().optional(),
  weightGrams: z.number().int().min(0).max(1_000_000).nullable().optional(), trackInventory: z.boolean().default(true), digitalContent: z.string().max(20000).nullable().optional(),
  initialStock: z.number().int().min(0).max(1_000_000).optional(), imageMediaId: z.string().uuid().nullable().optional(),
});

registerExecutor('product.upsert', {
  schema: productSchema,
  async precheck(db, _t, p) {
    if (!p.id) return {};
    const cur = (await db.query('SELECT price_minor FROM products WHERE id = $1', [p.id])).rows[0];
    if (cur && Number(cur.price_minor) !== p.priceMinor) return { requireApproval: [{ code: 'price_change', message: `Promena cene ${formatMoney(Number(cur.price_minor))} → ${formatMoney(p.priceMinor)} zahteva odobrenje.` }] };
    return {};
  },
  async execute(db, t, p) {
    if (p.kind === 'digital' && !p.digitalContent && !p.id) throw badRequest('Digitalni proizvod mora imati sadržaj za isporuku (tekst/ključ/link).');
    const slug = slugify(p.slug || p.name).slice(0, 80) || `proizvod-${randomToken(3)}`;
    let id = p.id;
    if (id) {
      const r = await db.query(`UPDATE products SET kind=$2, name=$3, slug=$4, description=$5, price_minor=$6, currency=$7, category_id=$8, status=$9, sku=$10, weight_grams=$11,
        track_inventory=$12, digital_content=coalesce($13, digital_content), image_media_id=$14, updated_at=now() WHERE id=$1`,
        [id, p.kind, p.name, slug, p.description, p.priceMinor, p.currency, p.categoryId ?? null, p.status, p.sku ?? null, p.weightGrams ?? null, p.trackInventory, p.digitalContent ?? null, p.imageMediaId ?? null]);
      if (!r.rowCount) throw notFound('Proizvod');
    } else {
      const exists = await db.query('SELECT 1 FROM products WHERE slug = $1', [slug]);
      if (exists.rowCount) throw conflict(`Proizvod sa adresom "${slug}" već postoji.`);
      id = (await db.query(`INSERT INTO products(business_id, kind, name, slug, description, price_minor, currency, category_id, status, sku, weight_grams, track_inventory, digital_content, image_media_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
        [t.businessId, p.kind, p.name, slug, p.description, p.priceMinor, p.currency, p.categoryId ?? null, p.status, p.sku ?? null, p.weightGrams ?? null, p.kind === 'physical' ? p.trackInventory : false, p.digitalContent ?? null, p.imageMediaId ?? null])).rows[0].id;
      if (p.kind === 'physical') await db.query('INSERT INTO inventory_levels(product_id, business_id, on_hand) VALUES ($1,$2,$3)', [id, t.businessId, p.initialStock ?? 0]);
    }
    const v = (await db.query('SELECT price_minor FROM products WHERE id = $1', [id])).rows[0];
    return { verified: Number(v.price_minor) === p.priceMinor, summary: `Proizvod "${p.name}" sačuvan (${formatMoney(p.priceMinor, p.currency)}).`, data: { productId: id } };
  },
});

registerExecutor('product.price_change', {
  schema: z.object({ productId: z.string().uuid(), priceMinor: z.number().int().min(0).max(1_000_000_000), reason: z.string().max(300).optional() }),
  async execute(db, _t, p) {
    const r = await db.query('UPDATE products SET price_minor = $2, updated_at = now() WHERE id = $1 RETURNING name, currency', [p.productId, p.priceMinor]);
    if (!r.rowCount) throw notFound('Proizvod');
    return { verified: true, summary: `Nova cena za "${r.rows[0].name}": ${formatMoney(p.priceMinor, r.rows[0].currency)}.` };
  },
});

registerExecutor('inventory.adjust', {
  schema: z.object({ productId: z.string().uuid(), delta: z.number().int().min(-100000).max(100000).refine((d) => d !== 0, 'Promena ne može biti 0'), reason: z.string().trim().min(2).max(200) }),
  async execute(db, t, p) {
    const r = await db.query('UPDATE inventory_levels SET on_hand = on_hand + $2 WHERE product_id = $1 AND on_hand + $2 >= reserved RETURNING on_hand', [p.productId, p.delta]);
    if (!r.rowCount) throw conflict('Korekcija bi spustila zalihe ispod rezervisane količine ili proizvod nema praćenje zaliha.');
    await db.query("INSERT INTO inventory_movements(business_id, product_id, kind, delta, reason) VALUES ($1,$2,'adjustment',$3,$4)", [t.businessId, p.productId, p.delta, p.reason]);
    const low = r.rows[0].on_hand <= 3;
    if (low) await db.query("INSERT INTO tasks(business_id, kind, title, detail, severity, ref_type, ref_id) SELECT $1,'warning','Niske zalihe: ' || name, 'Na stanju: ' || $3, 'warning','product',$2 FROM products WHERE id = $2", [t.businessId, p.productId, r.rows[0].on_hand]);
    return { verified: true, summary: `Zalihe ažurirane (${p.delta > 0 ? '+' : ''}${p.delta}). Na stanju: ${r.rows[0].on_hand}.`, data: { onHand: r.rows[0].on_hand } };
  },
});

registerExecutor('order.update_status', {
  schema: z.object({ orderId: z.string().uuid(), status: z.enum(Object.keys(ORDER_STATUS_SR) as [string, ...string[]]), note: z.string().max(300).default('') }),
  async precheck(db, _t, p) {
    const o = (await db.query('SELECT status FROM orders WHERE id = $1', [p.orderId])).rows[0];
    if (!o) return { deny: [{ code: 'order_missing', message: 'Narudžbina ne postoji.' }] };
    if (p.status === 'refunded') return { deny: [{ code: 'use_refund', message: 'Refundacija ide isključivo kroz radnju povraćaja (samo vlasnik).' }] };
    if (!canTransition(o.status, p.status)) return { deny: [{ code: 'invalid_transition', message: `Nedozvoljen prelaz: ${ORDER_STATUS_SR[o.status]} → ${ORDER_STATUS_SR[p.status]}.` }] };
    return {};
  },
  async execute(db, _t, p) {
    const o = (await db.query('SELECT status, payment_method FROM orders WHERE id = $1 FOR UPDATE', [p.orderId])).rows[0];
    if (!canTransition(o.status, p.status)) throw conflict('Status se u međuvremenu promenio.');
    if (p.status === 'cancelled') {
      await inventoryForOrder(db, p.orderId, o.status === 'pending' || o.status === 'awaiting_payment' || o.status === 'payment_failed' ? 'release' : 'release');
      await db.query("UPDATE payments SET status = 'cancelled', updated_at = now() WHERE order_id = $1 AND status = 'pending'", [p.orderId]);
      if (o.status === 'processing' && o.payment_method === 'card_sim') await db.query("INSERT INTO tasks(business_id, kind, title, detail, severity, ref_type, ref_id) SELECT business_id, 'todo', 'Otkazana plaćena narudžbina #' || number, 'Proverite da li je potreban povraćaj novca (samo vlasnik).', 'warning', 'order', id FROM orders WHERE id = $1", [p.orderId]);
    }
    if (p.status === 'processing' && o.status === 'pending') await inventoryForOrder(db, p.orderId, 'sale');
    await setOrderStatus(db, p.orderId, o.status, p.status, p.note);
    return { verified: true, summary: `Narudžbina: ${ORDER_STATUS_SR[o.status]} → ${ORDER_STATUS_SR[p.status]}.` };
  },
});

registerExecutor('refund.create', {
  schema: z.object({ orderId: z.string().uuid(), reason: z.string().trim().min(3).max(300) }),
  async execute(db, _t, p) {
    const pay = (await db.query("SELECT id, status FROM payments WHERE order_id = $1 AND status = 'succeeded'", [p.orderId])).rows[0];
    if (!pay) throw conflict('Nema uspešnog plaćanja karticom za ovu narudžbinu (pouzeće se vraća van sistema).');
    await db.query("UPDATE payments SET status = 'refunded', updated_at = now() WHERE id = $1", [pay.id]);
    const o = (await db.query('SELECT status FROM orders WHERE id = $1', [p.orderId])).rows[0];
    await setOrderStatus(db, p.orderId, o.status, 'refunded', `Povraćaj (simulacija): ${p.reason}`);
    return { verified: true, summary: 'Povraćaj evidentiran u simulatoru plaćanja — nijedan stvarni novac nije pomeren.' };
  },
});

// ───────────────────────── pricing & checkout (shared by storefront) ─────────────────────────
export const cartSchema = z.object({ items: z.array(z.object({ productId: z.string().uuid(), qty: z.number().int().min(1).max(100) })).min(1).max(50) });

export async function priceCart(db: Db, items: { productId: string; qty: number }[], shippingRateId?: string | null) {
  const merged = new Map<string, number>();
  for (const i of items) merged.set(i.productId, Math.min(100, (merged.get(i.productId) ?? 0) + i.qty));
  const ids = [...merged.keys()];
  const prods = (await db.query(`SELECT p.id, p.kind, p.name, p.price_minor, p.currency, p.weight_grams, p.track_inventory, coalesce(i.on_hand - i.reserved, 0) AS available
    FROM products p LEFT JOIN inventory_levels i ON i.product_id = p.id WHERE p.id = ANY($1) AND p.status = 'active'`, [ids])).rows;
  if (prods.length !== ids.length) throw badRequest('Neki proizvod više nije dostupan.');
  const currencies = new Set(prods.map((p) => p.currency));
  if (currencies.size > 1) throw badRequest('Korpa ne može imati proizvode u različitim valutama.');
  const lines = prods.map((p) => {
    const qty = merged.get(p.id)!;
    if (p.kind === 'physical' && p.track_inventory && Number(p.available) < qty) throw conflict(`Nema dovoljno na stanju: ${p.name} (dostupno ${p.available}).`);
    return { productId: p.id, name: p.name, kind: p.kind, qty, unitPriceMinor: Number(p.price_minor), totalMinor: Number(p.price_minor) * qty, weight: (p.weight_grams ?? 0) * qty };
  });
  const subtotal = lines.reduce((s, l) => s + l.totalMinor, 0);
  const needsShipping = lines.some((l) => l.kind === 'physical');
  const rates = needsShipping ? (await db.query('SELECT r.* FROM shipping_rates r WHERE r.active ORDER BY r.amount_minor')).rows : [];
  const weightKg = Math.ceil(lines.reduce((s, l) => s + l.weight, 0) / 1000);
  const options = rates.filter((r) => r.kind !== 'free_over' || subtotal >= Number(r.threshold_minor ?? Infinity)).map((r) => ({
    id: r.id, name: r.name, kind: r.kind,
    amountMinor: r.kind === 'pickup' || r.kind === 'free_over' ? 0 : r.kind === 'weight' ? Number(r.amount_minor) + Number(r.per_kg_minor ?? 0) * weightKg : Number(r.amount_minor),
  }));
  let shipping = 0; let chosen = null;
  if (needsShipping) {
    if (shippingRateId) { chosen = options.find((o) => o.id === shippingRateId); if (!chosen) throw badRequest('Izabrana dostava nije dostupna.'); shipping = chosen.amountMinor; }
  }
  return { lines, subtotalMinor: subtotal, shippingMinor: shipping, totalMinor: subtotal + shipping, currency: [...currencies][0] ?? 'RSD', needsShipping, shippingOptions: options, shippingRate: chosen };
}

export const checkoutSchema = cartSchema.extend({
  customer: z.object({ name: z.string().trim().min(2).max(160), email: z.string().trim().toLowerCase().email().max(254), phone: z.string().trim().regex(/^[+0-9 ()\/-]{6,25}$/).optional() }),
  shippingRateId: z.string().uuid().nullable().optional(),
  address: z.object({ street: z.string().trim().min(3).max(200), city: z.string().trim().min(2).max(80), postalCode: z.string().trim().regex(/^\d{5}$/, 'Poštanski broj: 5 cifara'), country: z.literal('RS').default('RS') }).optional(),
  paymentMethod: z.enum(['card_sim', 'cod']), consentMarketing: z.boolean().default(false), acceptTerms: z.literal(true, { message: 'Potrebno je prihvatiti uslove kupovine.' }),
});

export async function placeOrder(db: Db, businessId: string, input: z.infer<typeof checkoutSchema>) {
  const b = (await db.query('SELECT emergency_stop, settings FROM businesses WHERE id = $1', [businessId])).rows[0];
  if (b.emergency_stop) throw new AppError(503, 'paused', 'Prodavnica trenutno ne prima narudžbine.');
  const priced = await priceCart(db, input.items, input.shippingRateId);
  if (priced.needsShipping && !priced.shippingRate) throw badRequest('Izaberite način dostave.');
  if (priced.needsShipping && priced.shippingRate?.kind !== 'pickup' && !input.address) throw badRequest('Unesite adresu za dostavu.');
  const hasNonPhysical = priced.lines.some((l) => l.kind !== 'physical');
  if (input.paymentMethod === 'cod' && hasNonPhysical) throw badRequest('Pouzećem se mogu platiti samo fizički proizvodi.');
  await db.query("SELECT pg_advisory_xact_lock(hashtext('order:' || $1))", [businessId]);
  const number = (await db.query('SELECT coalesce(max(number), 1000) + 1 AS n FROM orders')).rows[0].n;
  const { id: customerId } = await findOrCreateCustomer(db, businessId, 'email', input.customer.email, input.customer.name, { email: input.customer.email, phone: input.customer.phone });
  await db.query("UPDATE customers SET status = CASE WHEN status = 'lead' THEN 'active' ELSE status END, last_activity_at = now() WHERE id = $1", [customerId]);
  const status = input.paymentMethod === 'cod' ? 'pending' : 'awaiting_payment';
  const order = (await db.query(`INSERT INTO orders(business_id, number, status, customer_id, customer_name, customer_email, customer_phone, shipping_address, shipping_rate_id,
      subtotal_minor, shipping_minor, total_minor, currency, payment_method) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
    [businessId, number, status, customerId, input.customer.name, input.customer.email, input.customer.phone ?? null, input.address ? JSON.stringify(input.address) : null,
      priced.shippingRate?.id ?? null, priced.subtotalMinor, priced.shippingMinor, priced.totalMinor, priced.currency, input.paymentMethod])).rows[0];
  for (const l of priced.lines) await db.query('INSERT INTO order_lines(business_id, order_id, product_id, name, kind, qty, unit_price_minor) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [businessId, order.id, l.productId, l.name, l.kind, l.qty, l.unitPriceMinor]);
  await inventoryForOrder(db, order.id, 'reserve');
  await db.query('INSERT INTO order_events(business_id, order_id, to_status, note) VALUES ($1,$2,$3,$4)', [businessId, order.id, status, 'Narudžbina kreirana na sajtu.']);
  await recordConsent(db, businessId, customerId, 'email', 'transactional', 'granted', 'checkout', `Narudžbina #${number}`);
  if (input.consentMarketing) await recordConsent(db, businessId, customerId, 'email', 'marketing', 'granted', 'checkout', `Označeno polje pri narudžbini #${number}`);
  await db.query("INSERT INTO events(business_id, type, data) VALUES ($1,'order.created',$2)", [businessId, JSON.stringify({ orderId: order.id, number })]);
  await db.query("INSERT INTO tasks(business_id, kind, title, detail, severity, ref_type, ref_id) VALUES ($1,'todo',$2,$3,'info','order',$4)",
    [businessId, `Nova narudžbina #${number}`, `${input.customer.name} — ${formatMoney(priced.totalMinor, priced.currency)} (${input.paymentMethod === 'cod' ? 'pouzeće' : 'kartica, simulacija'})`, order.id]);
  let paymentRef: string | null = null;
  if (input.paymentMethod === 'card_sim') {
    paymentRef = `simpay_${randomToken(12)}`;
    await db.query("INSERT INTO payments(business_id, order_id, provider, provider_ref, status, amount_minor, currency) VALUES ($1,$2,'payment_sim',$3,'pending',$4,$5)",
      [businessId, order.id, paymentRef, priced.totalMinor, priced.currency]);
  }
  return { orderId: order.id as string, number, status, totalMinor: priced.totalMinor, currency: priced.currency, paymentRef, accessToken: orderAccessToken(order.id) };
}

// ───────────────────────── payment simulator (separate "provider") ─────────────────────────
export function signPaymentEvent(body: string, ts = Math.floor(Date.now() / 1000)) { return `t=${ts},v1=${hmacSha256(config.paymentSimSecret, `${ts}.${body}`)}`; }
function verifyPaymentSig(header: string | undefined, raw: string) {
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header ?? '');
  return !!m && Math.abs(Date.now() / 1000 - Number(m[1])) <= 300 && safeEqualHex(hmacSha256(config.paymentSimSecret, `${m[1]}.${raw}`), m[2]);
}
const payEvent = z.object({ id: z.string().min(8).max(80), type: z.enum(['payment.succeeded', 'payment.failed', 'payment.cancelled']), paymentRef: z.string().max(80), amountMinor: z.number().int() });

export async function handlePaymentWebhook(raw: string, sig: string | undefined) {
  if (!verifyPaymentSig(sig, raw)) throw unauthorized('Neispravan potpis.');
  let ev; try { ev = payEvent.parse(JSON.parse(raw)); } catch { throw badRequest('Neispravan događaj.'); }
  const businessId = await withGlobal(async (db) => (await db.query('SELECT business_id FROM sys_payment_by_ref($1)', [ev.paymentRef])).rows[0]?.business_id as string | undefined);
  if (!businessId) throw notFound('Plaćanje');
  return withTenant({ businessId }, async (db) => {
    const ins = await db.query("INSERT INTO payment_events(business_id, provider, provider_event_id, payload_hash, outcome) VALUES ($1,'payment_sim',$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id",
      [businessId, ev.id, sha256(raw), ev.type]);
    if (!ins.rowCount) return { duplicate: true };
    const pay = (await db.query('SELECT id, order_id, status, amount_minor FROM payments WHERE provider_ref = $1 FOR UPDATE', [ev.paymentRef])).rows[0];
    if (Number(pay.amount_minor) !== ev.amountMinor) {
      await db.query("INSERT INTO tasks(business_id, kind, title, detail, severity, ref_type, ref_id) VALUES ($1,'incident','Neslaganje iznosa plaćanja','Iznos u događaju ne odgovara narudžbini — plaćanje nije prihvaćeno.','critical','payment',$2)", [businessId, pay.id]);
      return { ok: false, reason: 'amount_mismatch' };
    }
    if (pay.status !== 'pending') return { ok: true, ignored: `already ${pay.status}` };
    if (ev.type === 'payment.succeeded') {
      await db.query("UPDATE payments SET status = 'succeeded', updated_at = now() WHERE id = $1", [pay.id]);
      await onPaid(db, businessId, pay.order_id, 'Plaćanje potvrđeno (simulator, potpisan webhook).');
    } else {
      await db.query('UPDATE payments SET status = $2, updated_at = now() WHERE id = $1', [pay.id, ev.type === 'payment.failed' ? 'failed' : 'cancelled']);
      const o = (await db.query('SELECT status FROM orders WHERE id = $1', [pay.order_id])).rows[0];
      await inventoryForOrder(db, pay.order_id, 'release');
      await setOrderStatus(db, pay.order_id, o.status, ev.type === 'payment.failed' ? 'payment_failed' : 'cancelled', 'Plaćanje nije uspelo (simulator).');
    }
    await audit(db, { businessId, actorType: 'system', actorId: 'payment_sim', eventType: `payment.${ev.type.split('.')[1]}`, subjectType: 'order', subjectId: pay.order_id });
    return { ok: true };
  });
}

const PAY_PAGE = (ref: string, amount: string, merchant: string, returnUrl: string) => `<!doctype html><html lang="sr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Simulator plaćanja</title><style>body{font-family:system-ui,sans-serif;max-width:480px;margin:40px auto;padding:0 16px;color:#1a1a1a}.warn{background:#fff4d6;border:2px solid #c98a00;padding:12px;border-radius:8px}
button{display:block;width:100%;padding:14px;margin:10px 0;font-size:16px;border-radius:8px;border:1px solid #888;cursor:pointer}.ok{background:#1f7a3a;color:#fff}.fail{background:#b3261e;color:#fff}</style></head>
<body><div class="warn"><strong>SIMULACIJA PLAĆANJA.</strong> Ovo nije pravi platni provajder. Ne unosite podatke kartice — nijedno polje za karticu ne postoji i novac se ne naplaćuje.</div>
<h1>Plaćanje: ${amount}</h1><p>Prodavac: ${merchant}</p><p>Referenca: <code>${ref}</code></p>
<form method="post" action="/pay-sim/${ref}/complete"><input type="hidden" name="return" value="${returnUrl}">
<button class="ok" name="outcome" value="succeeded">Simuliraj uspešno plaćanje</button><button class="fail" name="outcome" value="failed">Simuliraj odbijeno plaćanje</button>
<button name="outcome" value="cancelled">Otkaži</button></form></body></html>`;

export function paymentSimRoutes(app: FastifyInstance) {
  app.post('/api/webhooks/payment-sim', async (req) => handlePaymentWebhook((req as any).rawBody ?? '', req.headers['x-mm-signature'] as string | undefined));
  app.get('/pay-sim/:ref', async (req, reply) => {
    const { ref } = parse(z.object({ ref: z.string().regex(/^simpay_[\w-]{10,40}$/) }), req.params);
    const q = parse(z.object({ return: z.string().url().optional() }), req.query);
    const info = await withGlobal(async (db) => (await db.query('SELECT business_id FROM sys_payment_by_ref($1)', [ref])).rows[0]);
    if (!info) throw notFound('Plaćanje');
    const p = await withTenant({ businessId: info.business_id }, async (db) => (await db.query('SELECT p.amount_minor, p.currency, p.status, b.name FROM payments p JOIN businesses b ON b.id = p.business_id WHERE p.provider_ref = $1', [ref])).rows[0]);
    const ret = q.return && q.return.startsWith(config.sitesOrigin) ? q.return : config.sitesOrigin;
    const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    reply.header('content-security-policy', `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${config.sitesOrigin}; frame-ancestors 'none'`).type('text/html');
    return PAY_PAGE(ref, esc(formatMoney(Number(p.amount_minor), p.currency)), esc(p.name), esc(ret));
  });
  app.post('/pay-sim/:ref/complete', async (req, reply) => {
    const { ref } = parse(z.object({ ref: z.string().regex(/^simpay_[\w-]{10,40}$/) }), req.params);
    if (!rateLimit(`pay:${ref}`, 10, 60_000)) throw new AppError(429, 'rate_limited', 'Previše pokušaja.');
    const body = parse(z.object({ outcome: z.enum(['succeeded', 'failed', 'cancelled']), return: z.string().optional() }), req.body);
    const info = await withGlobal(async (db) => (await db.query('SELECT business_id FROM sys_payment_by_ref($1)', [ref])).rows[0]);
    if (!info) throw notFound('Plaćanje');
    const amount = await withTenant({ businessId: info.business_id }, async (db) => Number((await db.query('SELECT amount_minor FROM payments WHERE provider_ref = $1', [ref])).rows[0].amount_minor));
    const ev = JSON.stringify({ id: `evt_${randomToken(12)}`, type: `payment.${body.outcome}`, paymentRef: ref, amountMinor: amount });
    await app.inject({ method: 'POST', url: '/api/webhooks/payment-sim', headers: { 'content-type': 'application/json', 'x-mm-signature': signPaymentEvent(ev) }, payload: ev });
    const ret = body.return && body.return.startsWith(config.sitesOrigin) ? body.return : config.sitesOrigin;
    return reply.redirect(ret, 303);
  });
}

// ───────────────────────── owner routes ─────────────────────────
export function commerceRoutes(app: FastifyInstance) {
  const owner = (t: Tenant) => ({ type: 'owner' as const, id: t.ownerId! });
  app.get('/api/b/:businessId/products', async (req) => withTenant(tenantOf(req), async (db) => ({
    products: (await db.query(`SELECT p.*, i.on_hand, i.reserved, c.name AS category_name, (p.digital_content IS NOT NULL) AS has_digital_content FROM products p
      LEFT JOIN inventory_levels i ON i.product_id = p.id LEFT JOIN product_categories c ON c.id = p.category_id ORDER BY p.created_at DESC`)).rows.map(({ digital_content, ...p }) => p),
    categories: (await db.query('SELECT * FROM product_categories ORDER BY name')).rows,
  })));
  app.post('/api/b/:businessId/products', async (req) => {
    const t = tenantOf(req); const b = parse(productSchema.omit({ id: true }), req.body);
    return withTenant(t, (db) => requestAction(db, t, { actor: owner(t), actionType: 'product.upsert', params: b }));
  });
  app.put('/api/b/:businessId/products/:id', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params); const b = parse(productSchema.omit({ id: true, initialStock: true }), req.body);
    return withTenant(t, (db) => requestAction(db, t, { actor: owner(t), actionType: 'product.upsert', params: { ...b, id } }));
  });
  app.post('/api/b/:businessId/products/:id/inventory', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params); const b = parse(z.object({ delta: z.number().int(), reason: z.string().min(2).max(200) }), req.body);
    return withTenant(t, (db) => requestAction(db, t, { actor: owner(t), actionType: 'inventory.adjust', params: { productId: id, ...b } }));
  });
  app.get('/api/b/:businessId/products/:id/movements', async (req) => {
    const { id } = parse(idParams, req.params);
    return withTenant(tenantOf(req), async (db) => (await db.query('SELECT * FROM inventory_movements WHERE product_id = $1 ORDER BY created_at DESC LIMIT 100', [id])).rows);
  });
  app.post('/api/b/:businessId/categories', async (req) => {
    const t = tenantOf(req); const b = parse(z.object({ name: z.string().trim().min(1).max(80) }), req.body);
    return withTenant(t, async (db) => (await db.query('INSERT INTO product_categories(business_id, name, slug) VALUES ($1,$2,$3) ON CONFLICT (business_id, slug) DO UPDATE SET name = EXCLUDED.name RETURNING *', [t.businessId, b.name, slugify(b.name)])).rows[0]);
  });
  app.get('/api/b/:businessId/shipping', async (req) => withTenant(tenantOf(req), async (db) => ({
    zones: (await db.query('SELECT * FROM shipping_zones')).rows, rates: (await db.query('SELECT * FROM shipping_rates ORDER BY amount_minor')).rows })));
  app.post('/api/b/:businessId/shipping/rates', async (req) => {
    const t = tenantOf(req);
    const b = parse(z.object({ name: z.string().min(2).max(80), kind: z.enum(['flat', 'free_over', 'weight', 'pickup']), amountMinor: z.number().int().min(0).default(0), thresholdMinor: z.number().int().min(0).optional(), perKgMinor: z.number().int().min(0).optional() }), req.body);
    return withTenant(t, async (db) => {
      const zone = (await db.query('SELECT id FROM shipping_zones LIMIT 1')).rows[0];
      return (await db.query('INSERT INTO shipping_rates(business_id, zone_id, name, kind, amount_minor, threshold_minor, per_kg_minor) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
        [t.businessId, zone.id, b.name, b.kind, b.amountMinor, b.thresholdMinor ?? null, b.perKgMinor ?? null])).rows[0];
    });
  });
  app.patch('/api/b/:businessId/shipping/rates/:id', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params); const b = parse(z.object({ active: z.boolean() }), req.body);
    return withTenant(t, async (db) => { const r = await db.query('UPDATE shipping_rates SET active = $2 WHERE id = $1', [id, b.active]); if (!r.rowCount) throw notFound('Dostava'); return { ok: true }; });
  });
  app.get('/api/b/:businessId/orders', async (req) => {
    const q = parse(z.object({ status: z.string().max(30).optional() }), req.query);
    return withTenant(tenantOf(req), async (db) => (await db.query('SELECT * FROM orders WHERE ($1::text IS NULL OR status = $1) ORDER BY created_at DESC LIMIT 300', [q.status ?? null])).rows
      .map((o) => ({ ...o, statusSr: ORDER_STATUS_SR[o.status], next: TRANSITIONS[o.status] ?? [] })));
  });
  app.get('/api/b/:businessId/orders/:id', async (req) => {
    const { id } = parse(idParams, req.params);
    return withTenant(tenantOf(req), async (db) => {
      const o = (await db.query('SELECT * FROM orders WHERE id = $1', [id])).rows[0];
      if (!o) throw notFound('Narudžbina');
      return { ...o, statusSr: ORDER_STATUS_SR[o.status], next: TRANSITIONS[o.status] ?? [],
        lines: (await db.query('SELECT * FROM order_lines WHERE order_id = $1', [id])).rows,
        events: (await db.query('SELECT * FROM order_events WHERE order_id = $1 ORDER BY id', [id])).rows,
        payments: (await db.query('SELECT provider, provider_ref, status, amount_minor, currency, created_at FROM payments WHERE order_id = $1', [id])).rows,
        deliveries: (await db.query('SELECT id, product_id, expires_at, download_count, max_downloads FROM digital_deliveries WHERE order_id = $1', [id])).rows };
    });
  });
  app.post('/api/b/:businessId/orders/:id/status', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params); const b = parse(z.object({ status: z.string().max(30), note: z.string().max(300).default('') }), req.body);
    return withTenant(t, (db) => requestAction(db, t, { actor: owner(t), actionType: 'order.update_status', params: { orderId: id, ...b } }));
  });
  app.post('/api/b/:businessId/orders/:id/refund', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params); const b = parse(z.object({ reason: z.string().min(3).max(300) }), req.body);
    return withTenant(t, (db) => requestAction(db, t, { actor: owner(t), actionType: 'refund.create', params: { orderId: id, ...b }, recentAuth: recentAuth(req) }));
  });
}

export { onPaid, inventoryForOrder };
