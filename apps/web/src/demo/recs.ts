/**
 * AI Manager in the static demo: DETERMINISTIC RULES over the demo data — not a language model.
 * Each rule belongs to one specialist agent. What an agent may do depends on its mode (Permission Engine):
 *   observe   → only an observation, no action offered;
 *   recommend → a recommendation the owner can accept or dismiss; nothing runs without the owner's confirmation;
 *   autonomous → not available in this phase (shown as a future capability).
 */
import { AGENTS } from '@server/modules/agents/definitions';
import type { BizData, Fact } from './types';
import { DAY_SR } from './types';
import { quality, sameDoc } from './site';
import { money, uid } from './util';

export { AGENTS };
export type Severity = 'high' | 'medium' | 'low';
export type Effect =
  | { kind: 'navigate'; to: string; label: string }
  | { kind: 'restock'; productId: string; amount: number; label: string }
  | { kind: 'deactivate'; productId: string; label: string }
  | { kind: 'addFaq'; title: string; text: string; label: string }
  | { kind: 'saveVersion'; label: string };
export interface Rec { id: string; agent: string; severity: Severity; title: string; reason: string; effect: Effect; risk: string }
export interface View extends Rec { mode: 'observe' | 'recommend'; decision?: 'accepted' | 'dismissed' }

export const AGENT_PHASE: Record<string, 'active' | 'core' | 'later'> = {
  manager: 'core', website_builder: 'active', ecommerce: 'active', communication: 'active', analysis: 'active', research: 'active',
  customers: 'later', voice: 'later', automation: 'later', social: 'later', marketing: 'later',
};
export const AGENT_DEMO_NOTE: Record<string, string> = {
  website_builder: 'Proverava kvalitet sajta i da li postoje nesačuvane izmene.',
  ecommerce: 'Prati zalihe, cene i opise proizvoda i usluga.',
  communication: 'Prati neodgovorene poruke u demo Inbox-u i priprema predloge odgovora po pravilima.',
  analysis: 'Proverava da li profil ima sve podatke potrebne kupcima.',
  research: 'Predlaže dopune Business Brain-a na osnovu postojećih podataka i pitanja kupaca.',
};

/** All rules. IDs are stable for the same situation, so an owner decision is remembered. */
export function rules(b: BizData): Rec[] {
  const out: Rec[] = []; const p = b.profile;
  const push = (r: Rec) => out.push(r);
  // analysis — profile completeness
  if (!p.phone.trim() && !p.email.trim()) push({ id: 'contact-missing', agent: 'analysis', severity: 'high', title: 'Dodajte kontakt podatke', reason: 'Profil nema ni telefon ni email, pa kupci nemaju kako da vas kontaktiraju.', effect: { kind: 'navigate', to: '/profil', label: 'Otvori profil' }, risk: 'Bez rizika — samo otvara formu.' });
  if (p.siteType !== 'digital_store' && p.hours.every((h) => h.closed)) push({ id: 'hours-missing', agent: 'analysis', severity: 'medium', title: 'Unesite radno vreme', reason: 'Svi dani su označeni kao neradni.', effect: { kind: 'navigate', to: '/profil', label: 'Otvori profil' }, risk: 'Bez rizika.' });
  if (!p.description.trim()) push({ id: 'description-missing', agent: 'analysis', severity: 'medium', title: 'Dodajte opis biznisa', reason: 'Opis se koristi na sajtu (uvod i „O nama").', effect: { kind: 'navigate', to: '/profil', label: 'Otvori profil' }, risk: 'Bez rizika.' });
  // ecommerce — stock and catalog
  for (const x of b.products.filter((x) => x.active && x.kind === 'physical' && x.stock !== null)) {
    if (x.stock! <= 0) push({ id: `oos-${x.id}`, agent: 'ecommerce', severity: 'high', title: `„${x.name}" nema na stanju`, reason: 'Proizvod je aktivan, a zaliha je 0. Na sajtu je označen kao „trenutno nema na stanju".', effect: { kind: 'deactivate', productId: x.id, label: 'Sakrij sa sajta (deaktiviraj)' }, risk: 'Proizvod se više neće prikazivati na sajtu dok ga ponovo ne aktivirate.' });
    else if (x.stock! <= 3) push({ id: `low-${x.id}-${x.stock}`, agent: 'ecommerce', severity: 'medium', title: `Niska zaliha: „${x.name}"`, reason: `Na stanju je još ${x.stock} kom.`, effect: { kind: 'restock', productId: x.id, amount: 10, label: 'Evidentiraj prijem 10 kom.' }, risk: 'Menja evidenciju zaliha u demo podacima (ništa se ne naručuje).' });
  }
  for (const s of b.services.filter((s) => s.active && s.priceMinor === null)) push({ id: `noprice-${s.id}`, agent: 'ecommerce', severity: 'low', title: `Usluga „${s.name}" nema cenu`, reason: 'Na sajtu piše „cena na upit". Kupci češće biraju usluge sa jasnom cenom.', effect: { kind: 'navigate', to: '/katalog', label: 'Otvori katalog' }, risk: 'Bez rizika.' });
  for (const x of b.products.filter((x) => x.active && !x.description.trim())) push({ id: `nodesc-${x.id}`, agent: 'ecommerce', severity: 'low', title: `Proizvod „${x.name}" nema opis`, reason: 'Opis pomaže kupcima da odluče.', effect: { kind: 'navigate', to: '/katalog', label: 'Otvori katalog' }, risk: 'Bez rizika.' });
  // website_builder
  if (!b.site.versions.length) push({ id: 'no-site', agent: 'website_builder', severity: 'medium', title: 'Napravite sajt', reason: 'Imate dovoljno podataka za predloge dizajna.', effect: { kind: 'navigate', to: '/sajt', label: 'Otvori Website Builder' }, risk: 'Bez rizika.' });
  else {
    const last = b.site.versions[b.site.versions.length - 1];
    if (b.site.draft && !sameDoc(b.site.draft, b.site.versions.find((v) => v.n === b.site.base)?.doc ?? last.doc)) push({ id: `unsaved-${b.site.versions.length}`, agent: 'website_builder', severity: 'low', title: 'Sajt ima nesačuvane izmene', reason: `Radna verzija se razlikuje od v${b.site.base ?? last.n}.`, effect: { kind: 'saveVersion', label: 'Sačuvaj kao novu verziju' }, risk: 'Pravi novu verziju; prethodne ostaju i mogu se vratiti.' });
    const q = quality(b.site.draft ?? last.doc, b);
    const err = q.issues.find((i) => i.severity === 'error');
    if (err) push({ id: `quality-${err.message.length}`, agent: 'website_builder', severity: 'high', title: 'Problem kvaliteta sajta', reason: err.message, effect: { kind: 'navigate', to: '/sajt', label: 'Otvori Website Builder' }, risk: 'Bez rizika.' });
  }
  // communication
  const waiting = b.conversations.filter((c) => c.status !== 'resolved' && c.messages.at(-1)?.from === 'customer');
  if (waiting.length) push({ id: `reply-${waiting.map((c) => c.id.slice(0, 4) + c.messages.length).join('')}`, agent: 'communication', severity: waiting.length > 2 ? 'high' : 'medium', title: `${waiting.length} ${waiting.length === 1 ? 'razgovor čeka' : 'razgovora čekaju'} odgovor`, reason: waiting.map((c) => `${c.customer}: „${c.messages.at(-1)!.text.slice(0, 60)}"`).join(' · '), effect: { kind: 'navigate', to: '/inbox', label: 'Otvori Inbox' }, risk: 'Bez rizika — odgovore uvek šaljete vi (u demo verziji simulirano).' });
  // research — Business Brain suggestions derived only from existing data
  const faq = b.facts.filter((f) => f.category === 'faq');
  const hasQ = (re: RegExp) => faq.some((f) => re.test(f.title.toLowerCase()));
  const open = p.hours.filter((h) => !h.closed);
  if (open.length && !hasQ(/radno vreme|radite/)) push({ id: 'faq-hours', agent: 'research', severity: 'low', title: 'Dodajte pitanje o radnom vremenu', reason: 'Kupci često pitaju za radno vreme, a u Business Brain-u nema tog odgovora.', effect: { kind: 'addFaq', title: 'Koje je vaše radno vreme?', text: open.map((h) => `${DAY_SR[h.day]} ${h.open}–${h.close}`).join(', ') + '.', label: 'Dodaj u Business Brain' }, risk: 'Dodaje odgovor iz vašeg radnog vremena; možete ga izmeniti ili obrisati.' });
  const asksDelivery = b.conversations.some((c) => c.messages.some((m) => m.from === 'customer' && /dostav/i.test(m.text)));
  const hasDeliveryInfo = b.facts.some((f) => (f.category === 'policy' || f.category === 'faq') && /dostav/i.test(f.title + f.text));
  if (asksDelivery && !hasDeliveryInfo) push({ id: 'faq-delivery', agent: 'research', severity: 'medium', title: 'Kupci pitaju za dostavu', reason: 'U Inbox-u postoji pitanje o dostavi, a Business Brain nema podatke o dostavi.', effect: { kind: 'navigate', to: '/brain', label: 'Otvori Business Brain' }, risk: 'Bez rizika.' });
  if (b.services.length + b.products.length === 0) push({ id: 'catalog-empty', agent: 'ecommerce', severity: 'medium', title: 'Dodajte usluge ili proizvode', reason: 'Katalog je prazan.', effect: { kind: 'navigate', to: '/katalog', label: 'Otvori katalog' }, risk: 'Bez rizika.' });
  return out;
}

const SEV: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
/** Rules filtered by agent configuration (Permission Engine) and the emergency stop. */
export function visibleRecs(b: BizData): View[] {
  if (b.stopped) return [];
  return rules(b).filter((r) => b.agents[r.agent]?.enabled).map((r) => ({ ...r, mode: b.agents[r.agent].mode, decision: b.decisions[r.id] }))
    .sort((x, y) => SEV[x.severity] - SEV[y.severity]);
}
export const openRecs = (b: BizData) => visibleRecs(b).filter((r) => !r.decision);

/** Owner-facing daily summary (template text filled from data). */
export function dailySummary(b: BizData): string[] {
  const lines: string[] = [];
  const waiting = b.conversations.filter((c) => c.status !== 'resolved' && c.messages.at(-1)?.from === 'customer').length;
  lines.push(waiting ? `${waiting} ${waiting === 1 ? 'poruka čeka' : 'poruka čekaju'} vaš odgovor.` : 'Nema poruka koje čekaju odgovor.');
  const low = b.products.filter((x) => x.active && x.kind === 'physical' && x.stock !== null && x.stock <= 3);
  if (low.length) lines.push(`Niska ili nulta zaliha: ${low.map((x) => `${x.name} (${x.stock})`).join(', ')}.`);
  const stockValue = b.products.filter((x) => x.kind === 'physical' && x.stock).reduce((s, x) => s + x.priceMinor * (x.stock ?? 0), 0);
  if (stockValue) lines.push(`Vrednost robe na stanju (po prodajnim cenama): ${money(stockValue)}.`);
  lines.push(b.site.versions.length ? `Sajt: poslednja sačuvana verzija je v${b.site.versions.at(-1)!.n}.` : 'Sajt još nije napravljen.');
  lines.push(`Business Brain: ${b.facts.length} ${b.facts.length === 1 ? 'informacija' : 'informacija'}, ${b.services.length} usluga, ${b.products.length} proizvoda.`);
  return lines;
}

/** Very small intent matcher for the manager box. Unknown questions are reported honestly. */
export function ask(b: BizData, q: string): string {
  const n = q.toLowerCase();
  const p = b.profile;
  if (/zalih|stanj/.test(n)) {
    const phys = b.products.filter((x) => x.kind === 'physical');
    return phys.length ? phys.map((x) => `${x.name}: ${x.stock ?? '—'} kom.${x.active ? '' : ' (neaktivan)'}`).join('\n') : 'Nema fizičkih proizvoda sa zalihama.';
  }
  if (/poruk|inbox|razgovor|kupc/.test(n)) {
    const w = b.conversations.filter((c) => c.status !== 'resolved');
    return w.length ? w.map((c) => `${c.customer} — ${c.messages.at(-1)!.text}`).join('\n') : 'Nema otvorenih razgovora.';
  }
  if (/radno vreme|radi/.test(n)) return p.hours.map((h) => `${DAY_SR[h.day]}: ${h.closed ? 'zatvoreno' : `${h.open}–${h.close}`}`).join('\n');
  if (/sajt|verzij/.test(n)) return b.site.versions.length ? `Sačuvano verzija: ${b.site.versions.length}. Poslednja: v${b.site.versions.at(-1)!.n} — ${b.site.versions.at(-1)!.note}.` : 'Sajt još nije napravljen. Otvorite Website Builder.';
  if (/cen|uslug|cenovnik/.test(n)) return b.services.length ? b.services.map((s) => `${s.name}: ${money(s.priceMinor)}`).join('\n') : 'Nema unetih usluga.';
  if (/danas|pregled|sta da|šta da|preporu/.test(n)) {
    const r = openRecs(b);
    return [...dailySummary(b), r.length ? `Preporuke: ${r.slice(0, 3).map((x) => x.title).join('; ')}.` : 'Nema otvorenih preporuka.'].join('\n');
  }
  return 'U demo režimu razumem samo osnovna pitanja (pravila, ne AI model). Pokušajte: „pregled za danas", „zalihe", „poruke", „radno vreme", „cene", „sajt".';
}

export function faqFact(title: string, text: string): Fact {
  const now = new Date().toISOString();
  return { id: uid(), category: 'faq', title, text, createdAt: now, updatedAt: now };
}
