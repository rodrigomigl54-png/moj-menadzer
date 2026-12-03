/**
 * Central AI Manager. Understands owner requests (Serbian, deterministic intent rules — NOT a language model),
 * delegates work to specialist agents through the Action Gateway, and reports truthfully what happened.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/pool.js';
import { withTenant } from '../../db/tenant.js';
import { parse, tenantOf, rateLimit } from '../../lib/http.js';
import { AppError } from '../../lib/errors.js';
import { normalize, formatMoney, parsePriceToMinor } from '../../lib/text.js';
import { requestAction, type Tenant, type ActionOutcome } from '../policy/gateway.js';
import { AGENTS } from '../agents/definitions.js';
import { brainSnapshot } from '../brain/brain.js';
import { overview } from '../reports/reports.js';
import { createProposals } from '../sites/sites.js';
import { parseInstruction } from '../sites/editor.js';
import { siteDocSchema } from '../sites/schema.js';
import { detectPatterns } from '../automations/automations.js';
import { analyze } from '../learning/learning.js';
import { ORDER_STATUS_SR } from '../commerce/commerce.js';
import { DETERMINISTIC_LABEL } from './responder.js';
import { routeModel } from './models.js';

export interface ManagerReply { text: string; intent: string; delegatedTo?: string; actions: ActionOutcome[]; mode: string; links?: { label: string; section: string }[] }

const HELP = `Mogu da:
• dam pregled poslovanja („kako ide posao?”)
• pokažem šta čeka vaše odobrenje, narudžbine, zalihe, poruke i kupce
• napravim predloge sajta („napravi sajt za prodavnicu”) i menjam sajt („promeni boju sajta u zelenu”)
• dodam proizvod („dodaj proizvod "Sveća lavanda" cena 1200”) ili predložim promenu cene („promeni cenu "Sveća lavanda" na 1500”)
• pripremim nacrt objave („napravi objavu za instagram o novoj kolekciji”) ili plan kampanje
• predložim automatizacije i analiziram šta smo naučili
• aktiviram hitno zaustavljanje („hitno zaustavi sve”)
Sve radnje prolaze kroz proveru dozvola; rizične čekaju vaše odobrenje.`;

const q = (s: string) => s.match(/["„“”'](.+?)["„“”']/)?.[1];

export async function managerReply(db: Db, t: Tenant, text: string, opts: { voice?: boolean } = {}): Promise<ManagerReply> {
  const n = normalize(text);
  const route = await routeModel(db, 'owner_chat');
  const mode = route.provider === 'deterministic' ? DETERMINISTIC_LABEL : `${route.label} (samo formulacija; odluke su determinističke)`;
  const R = (intent: string, body: string, extra: Partial<ManagerReply> = {}): ManagerReply => ({ text: body, intent, actions: [], mode, ...extra });
  const owner = t.ownerId ? { type: 'owner' as const, id: t.ownerId } : null;

  if (/(hitno zaust|zaustavi sve|stop sve|ugasi sve agente)/.test(n)) {
    if (!owner) return R('emergency', 'Hitno zaustavljanje se aktivira dugmetom u aplikaciji ili glasom vlasnika u aplikaciji.');
    await db.query('UPDATE businesses SET emergency_stop = true, emergency_stop_at = now() WHERE id = $1', [t.businessId]);
    await db.query("UPDATE jobs SET status = 'cancelled' WHERE status = 'queued'");
    await db.query("UPDATE messages SET delivery_status = 'blocked', error = 'Hitno zaustavljanje' WHERE delivery_status = 'queued'");
    const { audit } = await import('../audit.js');
    await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'emergency_stop.engaged', data: { via: 'manager_chat' } });
    return R('emergency', 'HITNO ZAUSTAVLJANJE JE AKTIVNO. Svi agenti, automatizacije i spoljne radnje su blokirani, a poruke u redu za slanje su zaustavljene. Ponovno pokretanje traži potvrdu lozinke (Podešavanja → Bezbednost).', { links: [{ label: 'Bezbednost', section: 'settings' }] });
  }
  if (/^(pomoc|help|sta mozes|sta znas da radis|komande)/.test(n) || n.length < 3) return R('help', HELP);
  if (/(kako ide|pregled|izvestaj|stanje posla|prihod|zarada|promet|rezime)/.test(n)) {
    const o = await overview(db);
    const lines = [`Prihod (7 dana): ${formatMoney(o.revenue.last7Minor)}; (30 dana): ${formatMoney(o.revenue.last30Minor)} iz ${o.revenue.orders30} narudžbina.`,
      `Razgovori koji čekaju vas: ${o.inbox.waiting_owner}. Zahtevi za odobrenje: ${o.approvalsPending}.`,
      `Kupci: ${o.customers.total} (novih za 30 dana: ${o.customers.new30}).`,
      o.lowStock.length ? `Niske zalihe: ${o.lowStock.map((p: any) => `${p.name} (${p.on_hand - p.reserved})`).join(', ')}.` : 'Nema proizvoda sa niskim zalihama.',
      o.emergencyStop ? 'PAŽNJA: hitno zaustavljanje je aktivno.' : ''];
    return R('report', lines.filter(Boolean).join('\n'), { delegatedTo: 'analysis', links: [{ label: 'Kontrolna tabla', section: 'dashboard' }] });
  }
  if (/(odobren|ceka.*odluk|sta ceka)/.test(n)) {
    const rows = (await db.query("SELECT action_type, actor_id, rationale FROM action_requests WHERE status = 'needs_approval' ORDER BY created_at DESC LIMIT 10")).rows;
    const { ACTIONS } = await import('../policy/actions.js');
    return R('approvals', rows.length ? `Čeka vaše odobrenje (${rows.length}):\n${rows.map((r) => `• ${ACTIONS[r.action_type]?.sr} — ${r.actor_id}${r.rationale ? `: ${r.rationale.slice(0, 80)}` : ''}`).join('\n')}` : 'Ništa ne čeka vaše odobrenje.', { links: [{ label: 'Odobrenja', section: 'approvals' }] });
  }
  if (/(porudzbin|narudzbin)/.test(n)) {
    const rows = (await db.query('SELECT number, status, total_minor, currency, customer_name FROM orders ORDER BY created_at DESC LIMIT 8')).rows;
    return R('orders', rows.length ? `Poslednje narudžbine:\n${rows.map((r) => `• #${r.number} ${r.customer_name} — ${formatMoney(Number(r.total_minor), r.currency)} — ${ORDER_STATUS_SR[r.status]}`).join('\n')}` : 'Još nema narudžbina.', { delegatedTo: 'ecommerce', links: [{ label: 'Narudžbine', section: 'commerce' }] });
  }
  if (/(zalih|lager|stanje robe)/.test(n)) {
    const rows = (await db.query("SELECT p.name, i.on_hand, i.reserved FROM products p JOIN inventory_levels i ON i.product_id = p.id WHERE p.status = 'active' ORDER BY i.on_hand - i.reserved LIMIT 10")).rows;
    return R('stock', rows.length ? `Zalihe (najmanje prvo):\n${rows.map((r) => `• ${r.name}: ${r.on_hand - r.reserved} dostupno (${r.reserved} rezervisano)`).join('\n')}` : 'Nema fizičkih proizvoda sa praćenjem zaliha.', { delegatedTo: 'ecommerce' });
  }
  if (/(dodaj proizvod)/.test(n)) {
    const name = q(text); const price = text.match(/cen\w*\s*:?\s*([\d.,]+)/i)?.[1];
    const minor = price ? parsePriceToMinor(price) : null;
    if (!name || minor === null) return R('product', 'Napišite naziv pod navodnicima i cenu, npr: dodaj proizvod "Sveća lavanda" cena 1200');
    const o = await requestAction(db, t, { actor: { type: 'agent', id: 'ecommerce' }, actionType: 'product.upsert', params: { kind: /digital/.test(n) ? 'digital' : 'physical', name, priceMinor: minor, digitalContent: /digital/.test(n) ? 'Sadržaj će dodati vlasnik.' : undefined, initialStock: 0 }, rationale: `Vlasnik (chat): „${text.slice(0, 200)}”` });
    return R('product', `E-commerce agent: ${o.summary}`, { delegatedTo: 'ecommerce', actions: [o] });
  }
  if (/(promeni cenu)/.test(n)) {
    const name = q(text); const price = text.match(/\bna\s+([\d.,]+)/i)?.[1]; const minor = price ? parsePriceToMinor(price) : null;
    if (!name || minor === null) return R('price', 'Napišite: promeni cenu "Naziv proizvoda" na 1500');
    const p = (await db.query('SELECT id FROM products WHERE lower(name) = lower($1)', [name])).rows[0];
    if (!p) return R('price', `Ne nalazim proizvod „${name}”.`);
    const o = await requestAction(db, t, { actor: { type: 'agent', id: 'ecommerce' }, actionType: 'product.price_change', params: { productId: p.id, priceMinor: minor }, rationale: `Vlasnik (chat): „${text.slice(0, 200)}”` });
    return R('price', `E-commerce agent: ${o.summary}`, { delegatedTo: 'ecommerce', actions: [o], links: [{ label: 'Odobrenja', section: 'approvals' }] });
  }
  if (/(napravi|kreiraj|predlo|novi).*(sajt|web|prodavnic)/.test(n)) {
    const siteType = /digital/.test(n) ? 'digital_store' : /(prodavnic|shop|online prodaj)/.test(n) ? 'physical_store' : 'service';
    const r = await createProposals(db, t, siteType);
    return R('site_create', `Website Builder agent je napravio ${r.proposals.length} predloga (${r.proposals.map((p) => `${p.directionSr}${p.recommended ? ' — preporuka' : ''}`).join(', ')}).${r.note ? `\n${r.note}` : ''}\nOtvorite „Sajt” da ih uporedite i izaberete.`, { delegatedTo: 'website_builder', links: [{ label: 'Website Builder', section: 'website' }] });
  }
  if (/(sajt|stranic|sekcij)/.test(n) && /(promeni|dodaj|ukloni|obrisi|pomeri|premesti|ukljuci|iskljuci)/.test(n)) {
    const site = (await db.query('SELECT s.id, v.document FROM sites s JOIN site_versions v ON v.id = s.draft_version_id ORDER BY s.created_at LIMIT 1')).rows[0];
    if (!site) return R('site_edit', 'Još nemate sajt. Recite „napravi sajt” da dobijete predloge.');
    const parsed = parseInstruction(siteDocSchema.parse(site.document), text);
    if (!parsed.ops.length) return R('site_edit', `Nisam prepoznao izmenu sajta.${parsed.unrecognized.length ? ` (Nejasno: „${parsed.unrecognized.join('”, „')}”)` : ''} Primeri: „promeni boju sajta u zelenu”, „dodaj sekciju česta pitanja”.`);
    const o = await requestAction(db, t, { actor: { type: 'agent', id: 'website_builder' }, actionType: 'site.patch', params: { siteId: site.id, ops: parsed.ops, summary: parsed.explanation.join(' ') }, rationale: `Vlasnik (chat): „${text.slice(0, 200)}”` });
    return R('site_edit', `Website Builder agent: ${o.summary}${parsed.unrecognized.length ? `\nNisam razumeo: „${parsed.unrecognized.join('”, „')}”.` : ''}\nIzmena je u NACRTU — objava ide posebno.`, { delegatedTo: 'website_builder', actions: [o], links: [{ label: 'Website Builder', section: 'website' }] });
  }
  if (/(objav|post)/.test(n) && /(instagram|facebook|tiktok|drustven)/.test(n)) {
    const platform = /facebook/.test(n) ? 'facebook' : /tiktok/.test(n) ? 'tiktok' : 'instagram';
    const topic = text.replace(/^.*?\bo\b\s*/i, '').slice(0, 300) || 'Novosti iz naše ponude';
    const s = await brainSnapshot(db);
    const o = await requestAction(db, t, { actor: { type: 'agent', id: 'social' }, actionType: 'social.post.draft', params: { platform, content: `${s.name}\n\n${topic.charAt(0).toUpperCase() + topic.slice(1)}${s.phone ? `\n📞 ${s.phone}` : ''}` } });
    return R('social', `Agent za društvene mreže: ${o.summary} Objavljivanje (simulirano) traži vaše odobrenje.`, { delegatedTo: 'social', actions: [o], links: [{ label: 'Marketing', section: 'marketing' }] });
  }
  if (/kampanj/.test(n)) {
    const o = await requestAction(db, t, { actor: { type: 'agent', id: 'marketing' }, actionType: 'campaign.plan', params: { name: `Kampanja ${new Date().toLocaleDateString('sr-Latn-RS')}`, goal: text.slice(0, 300), channel: /instagram/.test(n) ? 'instagram' : 'email', budgetMinor: 0 } });
    return R('campaign', `Marketing agent: ${o.summary}`, { delegatedTo: 'marketing', actions: [o] });
  }
  if (/automatiz/.test(n)) {
    const r = await detectPatterns(db, t);
    return R('automations', r.proposals.length ? `Agent za automatizacije je predložio ${r.proposals.length} automatizacija (sve su NEAKTIVNE dok ih ne uključite).` : 'Za sada nema dovoljno ponavljanja u podacima da bih predložio automatizaciju.', { delegatedTo: 'automation', actions: r.proposals, links: [{ label: 'Automatizacije', section: 'automations' }] });
  }
  if (/(naucio|naucili|lekcij|analiziraj)/.test(n)) {
    const r = await analyze(db, t);
    return R('learning', `Agent za analizu: ${r.outcomes.length ? r.outcomes.map((o) => o.summary).join('\n') : 'Nema dovoljno podataka za zaključke.'}`, { delegatedTo: 'analysis', actions: r.outcomes, links: [{ label: 'Učenje', section: 'learning' }] });
  }
  if (/(poruk|inbox|ko ceka|upit)/.test(n)) {
    const rows = (await db.query("SELECT v.channel, c.name FROM conversations v LEFT JOIN customers c ON c.id = v.customer_id WHERE v.status = 'waiting_owner' ORDER BY v.last_message_at DESC LIMIT 8")).rows;
    return R('inbox', rows.length ? `Čekaju vaš odgovor:\n${rows.map((r) => `• ${r.name ?? 'Nepoznat'} (${r.channel})`).join('\n')}` : 'Nijedan kupac trenutno ne čeka vaš odgovor.', { delegatedTo: 'communication', links: [{ label: 'Inbox', section: 'inbox' }] });
  }
  if (/(kupc|klijent)/.test(n)) {
    const r = (await db.query("SELECT count(*)::int AS n, count(*) FILTER (WHERE status = 'vip')::int AS vip, count(*) FILTER (WHERE created_at > now() - interval '30 days')::int AS new30 FROM customers")).rows[0];
    return R('customers', `Ukupno kupaca: ${r.n}; VIP: ${r.vip}; novih (30 dana): ${r.new30}.`, { delegatedTo: 'customers', links: [{ label: 'Kupci', section: 'customers' }] });
  }
  if (/(agent)/.test(n)) {
    const s = (await db.query('SELECT agent_key, enabled, autonomy FROM agent_settings')).rows;
    const lvl: Record<string, string> = { observe: 'posmatra', recommend: 'preporučuje', autonomous: 'autonoman' };
    return R('agents', AGENTS.map((a) => { const x = s.find((y) => y.agent_key === a.key); return `• ${a.name}: ${x?.enabled ? lvl[x.autonomy] : 'isključen'}`; }).join('\n'), { links: [{ label: 'Agenti', section: 'agents' }] });
  }
  if (/(sta znas o|moj biznis|podaci o biznisu|radno vreme|adres)/.test(n)) {
    const s = await brainSnapshot(db);
    return R('brain', [`Biznis: ${s.name} (${s.industry}).`, s.description, s.address && `Adresa: ${s.address.text}`, s.phone && `Telefon: ${s.phone}`, `Usluga u bazi: ${s.services.length}; potvrđenih činjenica: ${s.facts.length}.`].filter(Boolean).join('\n'), { links: [{ label: 'Business Brain', section: 'brain' }] });
  }
  return R('unknown', `Nisam siguran šta tražite. ${opts.voice ? 'Pokušajte kraće, npr. „kako ide posao”.' : HELP}`);
}

export function managerRoutes(app: FastifyInstance) {
  app.get('/api/b/:businessId/manager/messages', async (req) => withTenant(tenantOf(req), async (db) => (await db.query("SELECT role, content, meta, created_at FROM ai_messages WHERE channel = 'manager' ORDER BY created_at DESC LIMIT 100")).rows.reverse()));
  app.post('/api/b/:businessId/manager/chat', async (req) => {
    const t = tenantOf(req);
    if (!rateLimit(`mgr:${t.ownerId}`, 60, 60_000)) throw new AppError(429, 'rate_limited', 'Previše poruka u kratkom roku.');
    const b = parse(z.object({ text: z.string().trim().min(1).max(2000) }), req.body);
    return withTenant(t, async (db) => {
      await db.query("INSERT INTO ai_messages(business_id, channel, role, content) VALUES ($1,'manager','owner',$2)", [t.businessId, b.text]);
      const r = await managerReply(db, t, b.text);
      await db.query("INSERT INTO ai_messages(business_id, channel, role, content, meta) VALUES ($1,'manager','assistant',$2,$3)", [t.businessId, r.text, JSON.stringify({ intent: r.intent, delegatedTo: r.delegatedTo, mode: r.mode, links: r.links, actions: r.actions.map((a) => ({ id: a.id, status: a.status, summary: a.summary })) })]);
      return r;
    });
  });
}
