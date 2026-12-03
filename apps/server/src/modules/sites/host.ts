import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { withGlobal, withTenant } from '../../db/tenant.js';
import type { Db } from '../../db/pool.js';
import { parse, rateLimit } from '../../lib/http.js';
import { AppError, notFound, badRequest, unauthorized } from '../../lib/errors.js';
import { sha256, randomToken } from '../../lib/crypto.js';
import { escapeHtml as e, formatMoney } from '../../lib/text.js';
import { config, ROOT_DIR } from '../../config.js';
import { siteDocSchema, type SiteDoc } from './schema.js';
import { renderSiteHtml } from './sites.js';
import { renderPage } from './render.js';
import { brainSnapshot } from '../brain/brain.js';
import { answer } from '../ai/responder.js';
import { requestAction } from '../policy/gateway.js';
import { findOrCreateCustomer } from '../customers/customers.js';
import { priceCart, placeOrder, checkoutSchema, cartSchema, verifyOrderToken, deliveryToken, ORDER_STATUS_SR } from '../commerce/commerce.js';
import { createVoiceSession } from '../voice/voice.js';

type Resolved = { businessId: string; site: any; doc: SiteDoc; versionNumber: number; mode: 'published' | 'preview'; base: string; apiBase: string };

async function resolveSite(kind: 's' | 'p', key: string): Promise<Resolved> {
  if (!/^[a-z0-9-]{2,64}$/.test(key)) throw notFound('Sajt');
  const row = await withGlobal(async (db) => (await db.query(kind === 's' ? 'SELECT * FROM sys_site_by_slug($1)' : 'SELECT * FROM sys_site_by_preview_token($1)', [key])).rows[0]);
  if (!row) throw notFound('Sajt');
  return withTenant({ businessId: row.business_id }, async (db) => {
    const site = (await db.query('SELECT * FROM sites WHERE id = $1', [row.site_id])).rows[0];
    const vid = kind === 's' ? site.published_version_id : site.draft_version_id;
    if (!vid) throw notFound('Sajt');
    const v = (await db.query('SELECT document, number FROM site_versions WHERE id = $1', [vid])).rows[0];
    return { businessId: row.business_id, site, doc: siteDocSchema.parse(v.document), versionNumber: v.number, mode: kind === 's' ? 'published' : 'preview',
      base: kind === 's' ? `/s/${site.slug}/` : `/p/${key}/`, apiBase: kind === 's' ? `/s/${site.slug}/api` : `/p/${key}/api` };
  });
}

function ip(req: FastifyRequest) { return req.ip ?? 'unknown'; }
function limit(req: FastifyRequest, bucket: string, max: number) { if (!rateLimit(`site:${bucket}:${ip(req)}`, max, 60_000)) throw new AppError(429, 'rate_limited', 'Previše zahteva. Pokušajte malo kasnije.'); }

export async function buildSiteHost(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 64 * 1024, trustProxy: false });
  const siteJs = await readFile(resolve(ROOT_DIR, 'apps/server/public/site.js'), 'utf8');
  const apiOrigin = config.apiOrigin;

  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff').header('referrer-policy', 'strict-origin-when-cross-origin').header('permissions-policy', 'camera=(), geolocation=(), microphone=(self)')
      .header('content-security-policy', `default-src 'self'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; media-src 'self' blob:; form-action 'self' ${apiOrigin}; frame-ancestors 'self' ${config.webOrigin}; base-uri 'none'; object-src 'none'`);
    return payload;
  });
  app.setErrorHandler((err, _req, reply) => {
    const status = err instanceof AppError ? err.status : (err as any).statusCode && (err as any).statusCode < 500 ? (err as any).statusCode : 500;
    if (status >= 500 && !(err instanceof AppError)) console.error('[site-host]', err); // expected AppErrors (e.g. 503 paused) are not logged as crashes
    reply.code(status).send({ error: err instanceof AppError ? err.code : 'error', message: status >= 500 ? 'Došlo je do greške.' : (err as Error).message });
  });

  app.get('/_mm/site.js', async (_req, reply) => reply.type('application/javascript; charset=utf-8').header('cache-control', 'no-cache').send(siteJs));
  app.get('/', async (_req, reply) => reply.type('text/html').send('<!doctype html><meta charset="utf-8"><title>Moj Menadžer — lokalni host sajtova</title><p>Lokalni host generisanih sajtova (simulacija objavljivanja). Ništa ovde nije javno dostupno na internetu.</p>'));

  for (const kind of ['s', 'p'] as const) {
    const pre = `/${kind}/:key`;
    const page = async (req: FastifyRequest, reply: any, pageSlug: string) => {
      const { key } = req.params as { key: string };
      const r = await resolveSite(kind, key);
      const html = await withTenant({ businessId: r.businessId }, (db) => renderSiteHtml(db, r.site, r.doc, pageSlug, r.mode, r.base, `v${r.versionNumber}`));
      if (!html) throw notFound('Stranica');
      if (kind === 'p') reply.header('x-robots-tag', 'noindex');
      return reply.type('text/html; charset=utf-8').send(html);
    };
    app.get(`${pre}`, async (req, reply) => reply.redirect(`/${kind}/${(req.params as any).key}/`));
    app.get(`${pre}/`, (req, reply) => page(req, reply, ''));
    app.get(`${pre}/:page`, (req, reply) => {
      const p = (req.params as any).page as string;
      if (!/^[a-z0-9-]{1,40}$/.test(p) && p !== 'sitemap.xml' && p !== 'robots.txt') throw notFound('Stranica');
      if (p === 'robots.txt') return reply.type('text/plain').send(kind === 'p' ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\nSitemap: ${config.sitesOrigin}/s/${(req.params as any).key}/sitemap.xml\n`);
      if (p === 'sitemap.xml') return resolveSite(kind, (req.params as any).key).then((r) => reply.type('application/xml').send(
        `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${r.doc.pages.map((pg) => `<url><loc>${e(config.sitesOrigin + r.base + pg.slug)}</loc></url>`).join('')}</urlset>`));
      return page(req, reply, p);
    });

    app.get(`${pre}/api/media/:id`, async (req, reply) => {
      const { key, id } = parse(z.object({ key: z.string(), id: z.string().uuid() }), req.params);
      const r = await resolveSite(kind, key);
      const m = await withTenant({ businessId: r.businessId }, async (db) => (await db.query('SELECT mime, storage_key FROM media_assets WHERE id = $1', [id])).rows[0]);
      if (!m) throw notFound('Slika');
      return reply.type(m.mime).header('cache-control', 'public, max-age=3600').send(await readFile(resolve(config.storageDir, m.storage_key)));
    });
    app.post(`${pre}/api/chat`, async (req) => {
      limit(req, 'chat', 30);
      const { key } = req.params as { key: string };
      const b = parse(z.object({ visitorId: z.string().regex(/^[a-z0-9]{6,40}$/), text: z.string().trim().min(1).max(1000) }), req.body);
      const r = await resolveSite(kind, key);
      if (!r.site.chat_enabled) throw badRequest('Chat je isključen.');
      return withTenant({ businessId: r.businessId, ownerId: null }, async (db) => {
        const stop = (await db.query('SELECT emergency_stop FROM businesses WHERE id = $1', [r.businessId])).rows[0].emergency_stop;
        const a = stop ? { text: 'Asistent je trenutno pauziran. Ostavite upit kroz formu za kontakt.', intent: 'paused', grounded: false, handover: true, factIds: [] } : answer(await brainSnapshot(db), b.text);
        if (kind === 's') await logWebChat(db, r.businessId, b.visitorId, b.text, a.text, a.handover);
        return { reply: a.text, grounded: a.grounded, handover: a.handover, mode: 'deterministic' };
      });
    });
    app.post(`${pre}/api/inquiry`, async (req) => {
      limit(req, 'inquiry', 5);
      const { key } = req.params as { key: string };
      const b = parse(z.object({ name: z.string().trim().min(1).max(160), contact: z.string().trim().min(3).max(254), message: z.string().trim().min(1).max(2000), consentMarketing: z.boolean().default(false) }), req.body);
      const r = await resolveSite(kind, key);
      if (kind === 'p') return { ok: true, preview: true };
      return withTenant({ businessId: r.businessId, ownerId: null }, async (db) => {
        const o = await requestAction(db, { businessId: r.businessId, ownerId: null }, { actor: { type: 'visitor', id: `site:${r.site.slug}` }, actionType: 'inquiry.create', params: { ...b, channel: 'web_form' }, derivedFromUntrusted: true });
        if (o.status !== 'succeeded') throw badRequest('Upit trenutno nije moguće primiti.');
        return { ok: true };
      });
    });
    app.post(`${pre}/api/quote`, async (req) => {
      limit(req, 'quote', 60);
      const { key } = req.params as { key: string };
      const b = parse(cartSchema.extend({ shippingRateId: z.string().uuid().nullable().optional() }), req.body);
      const r = await resolveSite(kind, key);
      return withTenant({ businessId: r.businessId }, (db) => priceCart(db, b.items, b.shippingRateId));
    });
    app.post(`${pre}/api/checkout`, async (req) => {
      limit(req, 'checkout', 10);
      const { key } = req.params as { key: string };
      if (kind === 'p') throw badRequest('Pregled nacrta ne prima narudžbine.');
      const b = parse(checkoutSchema, req.body);
      const r = await resolveSite(kind, key);
      if (!r.doc.features.cart) throw badRequest('Ovaj sajt nema prodavnicu.');
      const o = await withTenant({ businessId: r.businessId }, (db) => placeOrder(db, r.businessId, b));
      const confirm = `${config.sitesOrigin}${r.base}narudzbina/${o.orderId}?t=${o.accessToken}`;
      return { orderNumber: o.number, next: o.paymentRef ? `${apiOrigin}/pay-sim/${o.paymentRef}?return=${encodeURIComponent(confirm)}` : confirm };
    });
    app.get(`${pre}/narudzbina/:orderId`, async (req, reply) => {
      const { key, orderId } = parse(z.object({ key: z.string(), orderId: z.string().uuid() }), req.params);
      const { t } = parse(z.object({ t: z.string().max(100) }), req.query);
      if (!verifyOrderToken(orderId, t)) throw unauthorized('Neispravan link narudžbine.');
      const r = await resolveSite(kind, key);
      const html = await withTenant({ businessId: r.businessId }, async (db) => {
        const o = (await db.query('SELECT * FROM orders WHERE id = $1', [orderId])).rows[0];
        if (!o) throw notFound('Narudžbina');
        const lines = (await db.query('SELECT name, qty, unit_price_minor FROM order_lines WHERE order_id = $1', [orderId])).rows;
        const dl = (await db.query("SELECT d.id, p.name, d.expires_at, d.download_count, d.max_downloads FROM digital_deliveries d LEFT JOIN products p ON p.id = d.product_id WHERE d.order_id = $1", [orderId])).rows;
        const main = `<section><div class="wrap"><h1>Narudžbina #${o.number}</h1><p class="lead">Status: <strong>${e(ORDER_STATUS_SR[o.status] ?? o.status)}</strong></p>
${o.status === 'payment_failed' ? '<p role="alert">Plaćanje nije uspelo. Možete pokušati ponovo novom narudžbinom.</p>' : ''}
<table><tbody>${lines.map((l) => `<tr><td>${e(l.name)} × ${l.qty}</td><td>${e(formatMoney(Number(l.unit_price_minor) * l.qty, o.currency))}</td></tr>`).join('')}<tr><th>Ukupno</th><th>${e(formatMoney(Number(o.total_minor), o.currency))}</th></tr></tbody></table>
${dl.length ? `<h2>Preuzimanje</h2><ul>${dl.map((d) => `<li><a href="${r.base}preuzimanje/${encodeURIComponent(deliveryToken(d.id))}">${e(d.name ?? 'Digitalni proizvod')}</a> — važi do ${e(new Date(d.expires_at).toLocaleString('sr-Latn-RS'))}, preuzimanja: ${d.download_count}/${d.max_downloads}</li>`).join('')}</ul>` : ''}
<p class="muted">Sačuvajte ovaj link — samo uz njega se vidi status narudžbine.${o.payment_method === 'card_sim' ? ' Plaćanje je bilo SIMULIRANO (nije naplaćen stvarni novac).' : ''}</p></div></section>`;
        return renderPage(r.doc, '', { mode: r.mode, base: r.base, brain: await brainSnapshot(db), products: [], chatEnabled: false, voiceEnabled: false, slug: r.site.slug, apiBase: r.apiBase }, main);
      });
      return reply.type('text/html; charset=utf-8').header('cache-control', 'no-store').header('referrer-policy', 'no-referrer').send(html);
    });
    app.get(`${pre}/preuzimanje/:token`, async (req, reply) => {
      limit(req, 'download', 20);
      const { key, token } = parse(z.object({ key: z.string(), token: z.string().max(200) }), req.params);
      const r = await resolveSite(kind, key);
      const found = await withGlobal(async (db) => (await db.query('SELECT * FROM sys_delivery_by_token($1)', [sha256(token)])).rows[0]);
      if (!found || found.business_id !== r.businessId) throw notFound('Preuzimanje');
      const content = await withTenant({ businessId: r.businessId }, async (db) => {
        const d = (await db.query(`UPDATE digital_deliveries SET download_count = download_count + 1 WHERE id = $1 AND expires_at > now() AND download_count < max_downloads
          RETURNING product_id, (SELECT status FROM orders WHERE id = order_id) AS order_status`, [found.delivery_id])).rows[0];
        if (!d) throw new AppError(410, 'expired', 'Link je istekao ili je dostignut broj preuzimanja.');
        if (!['paid', 'fulfilled', 'processing', 'shipped', 'delivered'].includes(d.order_status)) throw new AppError(403, 'not_paid', 'Narudžbina nije plaćena.');
        return (await db.query('SELECT name, slug, digital_content FROM products WHERE id = $1', [d.product_id])).rows[0];
      });
      return reply.type('text/plain; charset=utf-8').header('content-disposition', `attachment; filename="${content.slug}.txt"`).header('cache-control', 'no-store').send(content.digital_content ?? '');
    });
    app.post(`${pre}/api/voice/offer`, async (req) => {
      limit(req, 'voice', 6);
      const { key } = req.params as { key: string };
      const b = parse(z.object({ sdp: z.string().max(20000), type: z.literal('offer'), visitorId: z.string().regex(/^[a-z0-9]{6,40}$/) }), req.body);
      const r = await resolveSite(kind, key);
      if (!r.site.voice_enabled || !r.doc.features.voice) throw badRequest('Glasovni asistent nije uključen na ovom sajtu.');
      return createVoiceSession({ businessId: r.businessId, surface: 'website', sdp: b.sdp });
    });
  }
  return app;
}

async function logWebChat(db: Db, businessId: string, visitorId: string, text: string, reply: string, handover: boolean) {
  const { id: customerId } = await findOrCreateCustomer(db, businessId, 'web_chat', visitorId, `Posetilac ${visitorId.slice(0, 6)}`);
  let conv = (await db.query("SELECT id FROM conversations WHERE customer_id = $1 AND channel = 'web_chat' AND status <> 'closed' ORDER BY last_message_at DESC LIMIT 1", [customerId])).rows[0]?.id;
  if (!conv) conv = (await db.query("INSERT INTO conversations(business_id, customer_id, channel, subject) VALUES ($1,$2,'web_chat',$3) RETURNING id", [businessId, customerId, text.slice(0, 80)])).rows[0].id;
  await db.query("INSERT INTO messages(business_id, conversation_id, direction, author, body) VALUES ($1,$2,'inbound','customer',$3)", [businessId, conv, text]);
  await db.query("INSERT INTO messages(business_id, conversation_id, direction, author, body, delivery_status) VALUES ($1,$2,'outbound','ai',$3,'delivered')", [businessId, conv, reply]);
  await db.query('UPDATE conversations SET last_inbound_at = now(), last_message_at = now(), status = $2 WHERE id = $1', [conv, handover ? 'waiting_owner' : 'open']);
  if (handover) await db.query("INSERT INTO tasks(business_id, kind, title, detail, severity, ref_type, ref_id) VALUES ($1,'todo','Posetilac sajta čeka odgovor',$2,'info','conversation',$3)", [businessId, text.slice(0, 200), conv]);
  await db.query("INSERT INTO events(business_id, type, data) VALUES ($1,'message.received',$2)", [businessId, JSON.stringify({ conversationId: conv, channel: 'web_chat', customerId })]);
}
