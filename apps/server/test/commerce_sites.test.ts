import { describe, it, expect, beforeAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newOwner, newBusiness, onboard, getApp, PASSWORD, type Owner } from './helpers.js';
import { buildSiteHost } from '../src/modules/sites/host.js';
import { signPaymentEvent, deliveryToken } from '../src/modules/commerce/commerce.js';
import { withTenant, withGlobal } from '../src/db/tenant.js';
import { config } from '../src/config.js';

let O: Owner, biz: Awaited<ReturnType<typeof newBusiness>>, host: FastifyInstance, app: FastifyInstance;
let siteId = '', slug = '', physical = '', digital = '';
const T = () => ({ businessId: biz.id, ownerId: null });
const hostPost = (url: string, body: unknown) => host.inject({ method: 'POST', url, payload: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const customer = { name: 'Test Kupac', email: 'kupac@test.local', phone: '+381 60 123 4567' };

beforeAll(async () => {
  app = await getApp(); host = await buildSiteHost(); await host.ready();
  O = await newOwner(); biz = await newBusiness(O, { name: 'Prodavnica Test', modes: ['physical_retail', 'digital_products'], industry: 'retail_general' });
  await onboard(O, biz.base);
  physical = (await O.post(`${biz.base}/products`, { kind: 'physical', name: 'Saksija Test', priceMinor: 120000, initialStock: 3, weightGrams: 800 })).body.result.productId;
  digital = (await O.post(`${biz.base}/products`, { kind: 'digital', name: 'E-knjiga Test', priceMinor: 99000, digitalContent: 'SINTETICKI-KLJUC-123' })).body.result.productId;
});

describe('Website Builder', () => {
  it('generates several proposals from the Business Brain', async () => {
    const r = (await O.post(`${biz.base}/sites/proposals`, { siteType: 'physical_store' })).body;
    expect(r.proposals.length).toBeGreaterThanOrEqual(3);
    expect(r.proposals.filter((p: any) => p.recommended).length).toBe(1);
    const html = await O.get(`${biz.base}/sites/proposals/${r.proposals[0].id}/render`);
    expect(html.raw.headers['content-security-policy']).toMatch(/sandbox/);
    const d = await O.post(`${biz.base}/sites`, { proposalId: r.proposals[0].id, name: 'Prodavnica Test sajt' });
    expect(d.body.status).toBe('succeeded');
    siteId = d.body.result.siteId; slug = d.body.result.slug;
  });
  it('natural-language editing creates a new immutable version; rollback adds another version', async () => {
    const e = (await O.post(`${biz.base}/sites/${siteId}/edit`, { instruction: 'promeni boju u zelenu' })).body;
    expect(e.applied).toBe(true);
    const s = (await O.get(`${biz.base}/sites/${siteId}`)).body;
    expect(s.versions.length).toBe(2);
    const v1 = s.versions.find((v: any) => v.number === 1);
    const rb = await O.post(`${biz.base}/sites/${siteId}/rollback`, { versionId: v1.id });
    expect(rb.body.status).toBe('succeeded');
    expect((await O.get(`${biz.base}/sites/${siteId}`)).body.versions.length).toBe(3);
    const draft = await O.get(`${biz.base}/sites/${siteId}/render`);
    const body = typeof draft.body === 'string' ? draft.body : draft.raw.payload;
    expect(body).toMatch(/NACRT v3 — pregled u uređivaču/); expect(body).not.toMatch(/PREDLOG DIZAJNA/);
    await expect(withTenant(T(), (db) => db.query('UPDATE site_versions SET document = document WHERE site_id = $1', [siteId]))).rejects.toThrow();
  });
  it('an unrecognised instruction is reported and changes nothing', async () => {
    const e = (await O.post(`${biz.base}/sites/${siteId}/edit`, { instruction: 'neka sajt leti kao zmaj' })).body;
    expect(e.applied).toBe(false); expect(e.unrecognized.length).toBeGreaterThan(0);
  });
  it('R0: a half-understood or unsupported instruction applies nothing and creates no version; a product-image request is routed to the catalog', async () => {
    const before = (await O.get(`${biz.base}/sites/${siteId}`)).body.versions.length;
    const mixed = (await O.post(`${biz.base}/sites/${siteId}/edit`, { instruction: 'promeni boju u tamnoplavu i dodaj testimonijale' })).body;
    expect(mixed.applied).toBe(false); expect(mixed.safe).toBe(false); expect(mixed.message).toMatch(/Ništa nije primenjeno/);
    const img = (await O.post(`${biz.base}/sites/${siteId}/edit`, { instruction: 'dodaj sliku proizvoda' })).body;
    expect(img.applied).toBe(false); expect(img.message).toMatch(/katalogu/);
    expect((await O.get(`${biz.base}/sites/${siteId}`)).body.versions.length).toBe(before);
    const ok = (await O.post(`${biz.base}/sites/${siteId}/edit`, { instruction: 'promeni boju u tamnoplavu' })).body;
    expect(ok.applied).toBe(true);
    const s = (await O.get(`${biz.base}/sites/${siteId}`)).body;
    expect(s.versions.length).toBe(before + 1); expect(s.document.theme.brandColor).toBe('#1d3d6e');
    const restyled = (await O.post(`${biz.base}/sites/${siteId}/edit`, { instruction: 'promeni stil u moderno' })).body;
    expect(restyled.applied).toBe(true);
    expect((await O.get(`${biz.base}/sites/${siteId}`)).body.document.theme.colors.primary).toBe('#1d3d6e');
  });
  it('agent-requested publishing waits for approval; owner publish runs the local simulation', async () => {
    const viaAgent = (await O.post(`${biz.base}/sites/${siteId}/publish`, { viaAgent: true })).body;
    expect(viaAgent.status).toBe('needs_approval');
    const pub = (await O.post(`${biz.base}/sites/${siteId}/publish`, {})).body;
    expect(pub.status).toBe('succeeded'); expect(pub.summary).toMatch(/LOKALNO/);
    const page = await host.inject({ method: 'GET', url: `/s/${slug}/` });
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-security-policy']).toMatch(/script-src 'self'/);
    expect(page.body).toContain('Prodavnica Test');
    expect(page.body).toMatch(/<meta name="description"/);
  });
  it('quality gate blocks publishing when the site relies on facts that are no longer confirmed', async () => {
    const facts = (await O.get(`${biz.base}/brain/facts?status=confirmed`)).body as any[];
    const used = facts.filter((f) => ['contact', 'location', 'hours', 'service'].includes(f.category));
    for (const f of used) await O.patch(`${biz.base}/brain/facts/${f.id}`, { status: 'outdated' });
    const pub = (await O.post(`${biz.base}/sites/${siteId}/publish`, {})).body;
    expect(pub.status).toBe('denied');
    expect(pub.reasons.map((r: any) => r.code)).toContain('quality_unconfirmed_facts');
    for (const f of used) await O.patch(`${biz.base}/brain/facts/${f.id}`, { status: 'confirmed', replace: true });
  });
  it('preview links are noindex and do not accept orders', async () => {
    const s = (await O.get(`${biz.base}/sites/${siteId}`)).body;
    const p = await host.inject({ method: 'GET', url: `/p/${s.preview_token}/` });
    expect(p.headers['x-robots-tag']).toBe('noindex');
    const c = await hostPost(`/p/${s.preview_token}/api/checkout`, { items: [{ productId: physical, qty: 1 }], customer, paymentMethod: 'cod', acceptTerms: true });
    expect(c.statusCode).toBe(400);
  });
  it('website chat answers from confirmed facts', async () => {
    const r = await hostPost(`/s/${slug}/api/chat`, { visitorId: 'visitortest01', text: 'Koja je vaša adresa?' });
    expect(r.statusCode).toBe(200); expect(r.json().text ?? r.json().reply).toMatch(/Test ulica 1/);
  });
});

describe('e-commerce checkout & simulated payments', () => {
  let orderId = '', payRef = '';
  const ship = async () => ((await O.get(`${biz.base}/shipping`)).body.rates as any[]).find((r) => r.kind === 'flat').id;
  it('card checkout reserves stock and redirects to the payment SIMULATOR (no card fields anywhere)', async () => {
    const r = await hostPost(`/s/${slug}/api/checkout`, { items: [{ productId: physical, qty: 2 }, { productId: digital, qty: 1 }], customer, shippingRateId: await ship(),
      address: { street: 'Test ulica 5', city: 'Testgrad', postalCode: '11000' }, paymentMethod: 'card_sim', acceptTerms: true });
    expect(r.statusCode).toBe(200);
    payRef = /pay-sim\/(simpay_[\w-]+)/.exec(r.json().next)![1];
    // regression: the pay-sim link must use the public API origin (behind an HTTPS proxy it is not localhost)
    expect(r.json().next.startsWith('https://preview-4000.example.test/pay-sim/')).toBe(true);
    const page = await app.inject({ method: 'GET', url: `/pay-sim/${payRef}` });
    expect(page.body).toMatch(/SIMULACIJA/);
    expect(page.body).not.toMatch(/name="(card|cardnumber|cvv|cvc|exp)/i);
    // the form posts to the API origin and redirects back to the shop: CSP form-action must allow both (browsers enforce it on redirects)
    expect(String(page.headers['content-security-policy'])).toMatch(/form-action 'self' https?:\/\/[^;]*4100/);
    const inv = ((await O.get(`${biz.base}/products`)).body.products as any[]).find((p) => p.id === physical);
    expect(inv.reserved).toBe(2);
    orderId = ((await O.get(`${biz.base}/orders`)).body as any[])[0].id;
  });
  it('overselling is impossible', async () => {
    const r = await hostPost(`/s/${slug}/api/checkout`, { items: [{ productId: physical, qty: 2 }], customer, shippingRateId: await ship(), address: { street: 'Test ulica 5', city: 'Testgrad', postalCode: '11000' }, paymentMethod: 'cod', acceptTerms: true });
    expect(r.statusCode).toBe(409);
  });
  it('payment webhook: forged signature rejected; wrong amount flagged; valid event marks paid; replay is a no-op', async () => {
    const send = (body: string, sig: string) => app.inject({ method: 'POST', url: '/api/webhooks/payment-sim', headers: { 'content-type': 'application/json', 'x-mm-signature': sig }, payload: body });
    const order = (await O.get(`${biz.base}/orders/${orderId}`)).body;
    const forged = JSON.stringify({ id: 'evt_forged_0001', type: 'payment.succeeded', paymentRef: payRef, amountMinor: order.total_minor });
    expect((await send(forged, 't=1,v1=' + '0'.repeat(64))).statusCode).toBe(401);
    const wrong = JSON.stringify({ id: 'evt_wrong_amount1', type: 'payment.succeeded', paymentRef: payRef, amountMinor: 1 });
    expect((await send(wrong, signPaymentEvent(wrong))).json().reason).toBe('amount_mismatch');
    const ok = JSON.stringify({ id: 'evt_ok_000000001', type: 'payment.succeeded', paymentRef: payRef, amountMinor: order.total_minor });
    expect((await send(ok, signPaymentEvent(ok))).json().ok).toBe(true);
    expect((await send(ok, signPaymentEvent(ok))).json().duplicate).toBe(true);
    const after = (await O.get(`${biz.base}/orders/${orderId}`)).body;
    expect(after.status).toBe('paid');
    const inv = ((await O.get(`${biz.base}/products`)).body.products as any[]).find((p) => p.id === physical);
    expect(inv.on_hand).toBe(1); expect(inv.reserved).toBe(0);
  });
  it('digital delivery: tokenised link, expires after max downloads, wrong token refused', async () => {
    const d = (await O.get(`${biz.base}/orders/${orderId}`)).body.deliveries[0];
    const tok = deliveryToken(d.id);
    const r = await host.inject({ method: 'GET', url: `/s/${slug}/preuzimanje/${encodeURIComponent(tok)}` });
    expect(r.statusCode).toBe(200); expect(r.body).toBe('SINTETICKI-KLJUC-123');
    expect((await host.inject({ method: 'GET', url: `/s/${slug}/preuzimanje/${encodeURIComponent(tok + 'x')}` })).statusCode).toBe(404);
    for (let i = 0; i < 4; i++) await host.inject({ method: 'GET', url: `/s/${slug}/preuzimanje/${encodeURIComponent(tok)}` });
    expect((await host.inject({ method: 'GET', url: `/s/${slug}/preuzimanje/${encodeURIComponent(tok)}` })).statusCode).toBe(410);
    const stored = await withTenant(T(), async (db) => (await db.query('SELECT * FROM digital_deliveries WHERE id = $1', [d.id])).rows[0]);
    expect(JSON.stringify(stored)).not.toContain(tok.split('.')[1]); // only a hash is stored
  });
  it('order page requires the access token', async () => {
    expect((await host.inject({ method: 'GET', url: `/s/${slug}/narudzbina/${orderId}?t=pogresan` })).statusCode).toBe(401);
  });
  it('order status machine; refunds are owner-only and need re-authentication', async () => {
    expect((await O.post(`${biz.base}/orders/${orderId}/status`, { status: 'awaiting_payment' })).body.status).toBe('denied');
    expect((await O.post(`${biz.base}/orders/${orderId}/status`, { status: 'processing' })).body.status).toBe('succeeded');
    await withGlobal((db) => db.query("UPDATE sessions SET last_auth_at = now() - interval '1 hour'"));
    expect((await O.post(`${biz.base}/orders/${orderId}/refund`, { reason: 'Test povraćaj' })).body.status).toBe('denied');
    await O.post('/api/auth/reauth', { password: PASSWORD });
    const ok = (await O.post(`${biz.base}/orders/${orderId}/refund`, { reason: 'Test povraćaj' })).body;
    expect(ok.status).toBe('succeeded'); expect(ok.summary).toMatch(/simulator/i);
  });
  it('cash-on-delivery cannot be used for digital products; terms must be accepted', async () => {
    expect((await hostPost(`/s/${slug}/api/checkout`, { items: [{ productId: digital, qty: 1 }], customer, paymentMethod: 'cod', acceptTerms: true })).statusCode).toBe(400);
    expect((await hostPost(`/s/${slug}/api/checkout`, { items: [{ productId: digital, qty: 1 }], customer, paymentMethod: 'card_sim', acceptTerms: false })).statusCode).toBe(400);
  });
  it('no card data columns exist anywhere in the schema', async () => {
    const cols = await withGlobal(async (db) => (await db.query("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name ~* '(card_?number|pan|cvv|cvc|expiry)'")).rows);
    expect(cols).toEqual([]);
  });
  it('placing orders is blocked during an emergency stop', async () => {
    await O.post(`${biz.base}/emergency-stop`, { active: true });
    const r = await hostPost(`/s/${slug}/api/checkout`, { items: [{ productId: digital, qty: 1 }], customer, paymentMethod: 'card_sim', acceptTerms: true });
    expect(r.statusCode).toBe(503);
    await O.post('/api/auth/reauth', { password: PASSWORD });
    await O.post(`${biz.base}/emergency-stop`, { active: false });
  });
});
