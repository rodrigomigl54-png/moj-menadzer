import { ownerPool, appPool } from '../db/pool.js';
import { withGlobal, withTenant } from '../db/tenant.js';
import { hashPassword } from '../lib/crypto.js';
import { createBusiness } from '../modules/businesses/businesses.js';
import { requestAction } from '../modules/policy/gateway.js';
import { upsertConfirmedFact, DAY_SR } from '../modules/brain/brain.js';
import { parsePriceToMinor, slugify } from '../lib/text.js';
import { createProposals } from '../modules/sites/sites.js';
import { placeOrder, onPaid } from '../modules/commerce/commerce.js';
import { processInbound } from '../modules/inbox/inbox.js';
import { recordConsent } from '../modules/customers/consent.js';
import { runJobsOnce } from '../modules/jobs/jobs.js';
import { detectPatterns } from '../modules/automations/automations.js';
import { OWNERS, BUSINESSES, INDUSTRY_KNOWLEDGE } from './data.js';
import '../app.js'; // registers all executors

export async function seed({ quiet = false } = {}) {
  const log = (...a: unknown[]) => { if (!quiet) console.log(...a); };
  const op = ownerPool();
  await op.query('TRUNCATE industry_knowledge RESTART IDENTITY');
  for (const [i, t, c, s] of INDUSTRY_KNOWLEDGE) await op.query('INSERT INTO industry_knowledge(industry, topic, content, source) VALUES ($1,$2,$3,$4)', [i, t, c, s]);
  await op.end();

  const ownerIds: string[] = [];
  for (const o of OWNERS) {
    const hash = await hashPassword(o.password);
    const id = await withGlobal(async (db) => {
      const ex = (await db.query('SELECT id FROM owners WHERE email = $1', [o.email])).rows[0];
      if (ex) return ex.id;
      return (await db.query('INSERT INTO owners(email, password_hash, display_name) VALUES ($1,$2,$3) RETURNING id', [o.email, hash, o.displayName])).rows[0].id;
    });
    ownerIds.push(id);
  }
  const out: Record<string, string> = {};
  for (const b of BUSINESSES) {
    const ownerId = ownerIds[b.owner];
    const existing = await withGlobal(async (db) => (await db.query("SELECT 1 FROM owners WHERE id = $1", [ownerId])).rowCount);
    const biz = await createBusiness(ownerId, { name: b.name, industry: b.industry as any, modes: b.modes as any });
    out[b.name] = biz.id;
    const t = { businessId: biz.id, ownerId };
    const owner = { type: 'owner' as const, id: ownerId };
    await withTenant(t, async (db) => {
      const ob = b.onboarding as any;
      const put = (category: any, key: string, value: Record<string, unknown>) => upsertConfirmedFact(db, t, { category, key, value }, 'onboarding', true);
      if (ob.tagline) await put('identity', 'tagline', { text: ob.tagline });
      if (ob.description) await put('identity', 'description', { text: ob.description });
      for (const s of ob.services ?? []) await put('service', slugify(s.name), { name: s.name, price_minor: parsePriceToMinor(s.price), currency: 'RSD', ...(s.duration_min ? { duration_min: s.duration_min } : {}) });
      for (const [d, h] of Object.entries(ob.hours ?? {})) await put('hours', d, h as any);
      if (ob.address) await put('location', 'address', { text: ob.address, city: ob.city });
      if (ob.phone) await put('contact', 'phone', { text: ob.phone });
      if (ob.email) await put('contact', 'email', { text: ob.email });
      if (ob.primaryColor) await put('brand', 'primary_color', { hex: ob.primaryColor });
      if (ob.tone) await put('brand', 'tone', { text: ob.tone });
      for (const f of ob.faq ?? []) await put('faq', slugify(f.q).slice(0, 60), f);
      for (const [k, v] of Object.entries(ob.policies ?? {})) await put('policy', slugify(k), { title: k, text: v });
      // one unverified agent proposal to show the confirm/reject flow
      await requestAction(db, t, { actor: { type: 'agent', id: 'research' }, actionType: 'brain.fact.propose', params: { category: 'faq', key: 'parking', value: { q: 'Ima li parkinga?', a: 'Parking je dostupan u blizini (NEPROVERENO).' }, provenance: 'research', confidence: 0.4, sourceRef: 'sintetički primer' } });
      for (const p of (b as any).products ?? []) await requestAction(db, t, { actor: owner, actionType: 'product.upsert', params: p });
      // site: proposals → draft → publish (owner)
      const pr = await createProposals(db, t, b.siteType);
      const draft = await requestAction(db, t, { actor: owner, actionType: 'site.draft.create', params: { proposalId: pr.proposals[0].id, name: b.name } });
      const siteId = (draft.result as any)?.siteId;
      if (siteId && b.owner === 0) {
        const pub = await requestAction(db, t, { actor: owner, actionType: 'site.publish', params: { siteId } });
        log(`  sajt ${b.name}: ${pub.status} — ${pub.summary}`);
      }
    });
    log(`biznis: ${b.name} (${biz.slug})`);
  }

  // commerce + inbox activity for "Bašta i Dom" and "Salon Lavanda"
  const bastaId = out['Bašta i Dom'], salonId = out['Salon Lavanda'], ucionicaId = out['Učionica Plus'];
  await withTenant({ businessId: bastaId }, async (db) => {
    const prods = (await db.query("SELECT id, name FROM products ORDER BY created_at")).rows;
    const rate = (await db.query("SELECT id FROM shipping_rates WHERE kind = 'flat'")).rows[0].id;
    const people = [['Jelena Primer', 'jelena@primer.example'], ['Marko Test', 'marko@primer.example'], ['Ana Uzorak', 'ana@primer.example']];
    for (const [i, [name, email]] of people.entries()) {
      const o = await placeOrder(db, bastaId, { items: [{ productId: prods[i % 2].id, qty: 1 + i }], customer: { name, email }, shippingRateId: rate,
        address: { street: 'Probna 1', city: 'Beograd', postalCode: '11000', country: 'RS' }, paymentMethod: i === 2 ? 'cod' : 'card_sim', consentMarketing: i === 0, acceptTerms: true });
      if (o.paymentRef) { await db.query("UPDATE payments SET status = 'succeeded' WHERE provider_ref = $1", [o.paymentRef]); await onPaid(db, bastaId, o.orderId, 'Seed: simulirano plaćanje.'); }
    }
  });
  await withTenant({ businessId: ucionicaId }, async (db) => {
    const p = (await db.query('SELECT id FROM products ORDER BY created_at LIMIT 1')).rows[0];
    const o = await placeOrder(db, ucionicaId, { items: [{ productId: p.id, qty: 1 }], customer: { name: 'Petar Primer', email: 'petar@primer.example' }, paymentMethod: 'card_sim', consentMarketing: false, acceptTerms: true });
    await db.query("UPDATE payments SET status = 'succeeded' WHERE provider_ref = $1", [o.paymentRef]); await onPaid(db, ucionicaId, o.orderId, 'Seed: simulirano plaćanje.');
  });
  await withTenant({ businessId: salonId }, async (db) => {
    const t = { businessId: salonId, ownerId: null };
    await processInbound(db, t, { channel: 'instagram', externalUserId: 'ig_sim_1001', name: 'Milica (Instagram, sintetički)', text: 'Zdravo, koliko košta žensko šišanje?' });
    await processInbound(db, t, { channel: 'whatsapp', externalUserId: '+381600000001', name: 'Ivana (WhatsApp, sintetički)', text: 'Da li radite subotom?' });
    await processInbound(db, t, { channel: 'email', externalUserId: 'nikola@primer.example', name: 'Nikola (email, sintetički)', text: 'Želim da zakažem farbanje za petak.', email: 'nikola@primer.example' });
    await processInbound(db, t, { channel: 'facebook', externalUserId: 'fb_sim_77', name: 'Sanja (Facebook, sintetički)', text: 'STOP' });
    const c = (await db.query("SELECT id FROM customers WHERE name LIKE 'Milica%'")).rows[0];
    await recordConsent(db, salonId, c.id, 'instagram', 'marketing', 'granted', 'owner', 'Sintetički primer: usmena saglasnost zabeležena u salonu.');
    await detectPatterns(db, { businessId: salonId, ownerId: ownerIds[0] });
  });
  await withTenant({ businessId: bastaId }, (db) => detectPatterns(db, { businessId: bastaId, ownerId: ownerIds[0] }));
  while (await runJobsOnce()) { /* drain */ }
  log(`\nDemo nalog: ${OWNERS[0].email} / ${OWNERS[0].password}\nDrugi nalog (izolacija): ${OWNERS[1].email} / ${OWNERS[1].password}`);
  return { ownerIds, businesses: out };
}

if (process.argv[1]?.endsWith('seed.ts')) {
  const already = await withGlobal(async (db) => (await db.query("SELECT 1 FROM owners WHERE email = 'demo@mojmenadzer.local'")).rowCount);
  if (already) { console.log('Demo podaci već postoje. Za ponovno punjenje: pnpm db:reset && pnpm migrate && pnpm seed'); }
  else await seed();
  await appPool.end();
}
