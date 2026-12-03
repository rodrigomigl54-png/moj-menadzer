/**
 * Synthetic demo data. Every business, person, address, phone number and message here is invented
 * (".example" email domains, "000" phone numbers). No real people or companies.
 */
import type { AgentCfg, BizData, Conversation, DemoState, Fact, FactCategory, HoursRow, Product, Profile, Service, SiteType } from './types';
import { DAY_ORDER } from './types';
import { uid, nowIso } from './util';
import { proposals } from './site';

const hours = (wk: [string, string] | null, sat: [string, string] | null, sun: [string, string] | null = null): HoursRow[] =>
  DAY_ORDER.map((day) => {
    const v = day === 'sat' ? sat : day === 'sun' ? sun : wk;
    return { id: uid(), day, open: v?.[0] ?? '09:00', close: v?.[1] ?? '17:00', closed: !v };
  });
const fact = (category: FactCategory, title: string, text: string): Fact => ({ id: uid(), category, title, text, createdAt: nowIso(), updatedAt: nowIso() });
const svc = (name: string, price: number | null, durationMin: number | null, category: string, description = ''): Service =>
  ({ id: uid(), name, description, priceMinor: price === null ? null : price * 100, durationMin, category, active: true });
const prod = (name: string, price: number, category: string, kind: Product['kind'], stock: number | null, description: string): Product =>
  ({ id: uid(), name, description, priceMinor: price * 100, category, kind, stock, active: true });
const minsAgo = (m: number) => new Date(Date.now() - m * 60000).toISOString();
const conv = (channel: Conversation['channel'], customer: string, status: Conversation['status'], unread: boolean, msgs: [('customer' | 'owner'), string, number][]): Conversation =>
  ({ id: uid(), channel, customer, status, unread, messages: msgs.map(([from, text, m]) => ({ id: uid(), from, text, at: minsAgo(m) })) });

export const PHASE1_AGENTS = ['website_builder', 'ecommerce', 'communication', 'analysis', 'research'] as const;
export const defaultAgents = (): Record<string, AgentCfg> => ({
  website_builder: { enabled: true, mode: 'recommend' }, ecommerce: { enabled: true, mode: 'recommend' }, communication: { enabled: true, mode: 'recommend' },
  analysis: { enabled: true, mode: 'observe' }, research: { enabled: true, mode: 'recommend' },
});

function biz(profile: Profile, rest: Partial<BizData>): BizData {
  return {
    id: uid(), createdAt: nowIso(), profile, facts: [], services: [], products: [], categories: [], site: { draft: null, base: null, versions: [] },
    conversations: [], agents: defaultAgents(), decisions: {}, stopped: false,
    log: [{ id: uid(), at: nowIso(), actor: 'Sistem', text: 'Demo poslovni profil je napravljen sa sintetičkim podacima.' }], ...rest,
  };
}

export function newBusiness(input: { name: string; siteType: SiteType; industry: string }): BizData {
  return biz({
    name: input.name.trim(), industry: input.industry, siteType: input.siteType, tagline: '', description: '', phone: '', email: '', address: '', city: '',
    hours: hours(input.siteType === 'digital_store' ? null : ['09:00', '17:00'], null), brandColor: '#2f5bd3',
  }, { categories: [] });
}

export function seedState(): DemoState {
  const salon = biz({
    name: 'Salon Lavanda', industry: 'beauty', siteType: 'service', tagline: 'Nega kose i lica u srcu Novog Sada',
    description: 'Mali salon sa četiri radna mesta. Šišanje, farbanje, feniranje i tretmani lica, uz zakazivanje termina.',
    phone: '+381 21 000 0012', email: 'kontakt@salon-lavanda.example', address: 'Primer ulica 12', city: 'Novi Sad',
    hours: hours(['09:00', '20:00'], ['09:00', '15:00']), brandColor: '#6d4c8f',
  }, {
    categories: ['Kosa', 'Lice'],
    services: [svc('Žensko šišanje', 1800, 45, 'Kosa'), svc('Muško šišanje', 1000, 30, 'Kosa'), svc('Farbanje kose', 4500, 120, 'Kosa', 'Cena zavisi od dužine kose.'),
      svc('Feniranje', 900, 30, 'Kosa'), svc('Tretman lica', 3200, 60, 'Lice', 'Čišćenje i hidratacija.'), svc('Konsultacije za negu', null, 20, 'Lice')],
    facts: [
      fact('faq', 'Da li moram da zakažem termin?', 'Preporučujemo zakazivanje, ali primamo i bez zakazivanja kada ima slobodnih mesta.'),
      fact('faq', 'Da li mogu da platim karticom?', 'Da, u salonu primamo kartice i gotovinu.'),
      fact('policy', 'Otkazivanje termina', 'Termin možete otkazati najkasnije 4 sata ranije.'),
      fact('story', 'Iskusan tim', 'Četiri frizerke sa dugogodišnjim iskustvom.'),
      fact('story', 'Prirodna kozmetika', 'Koristimo preparate bez agresivnih hemikalija.'),
      fact('brand', 'Ton komunikacije', 'Topao i profesionalan, obraćanje sa „Vi".'),
      fact('audience', 'Glavni kupci', 'Zaposlene žene 25–55 godina iz centra grada.'),
      fact('note', 'Nabavka', 'Proveriti zalihe boja za kosu svakog ponedeljka.'),
    ],
    conversations: [
      conv('whatsapp', 'Ana M.', 'open', true, [['customer', 'Dobar dan, koliko košta farbanje kose?', 35]]),
      conv('instagram', 'Jelena K.', 'open', true, [['customer', 'Da li radite subotom?', 120]]),
      conv('email', 'Milica R.', 'waiting', false, [['customer', 'Želela bih termin za tretman lica sledeće nedelje.', 1500], ['owner', 'Hvala na poruci! Imamo slobodne termine u utorak i četvrtak posle 14h. Koji vam odgovara?', 1440]]),
      conv('web', 'Ivana T.', 'resolved', false, [['customer', 'Gde se tačno nalazite?', 4000], ['owner', 'Nalazimo se u ulici Primer ulica 12, Novi Sad.', 3950], ['customer', 'Hvala!', 3900]]),
    ],
  });
  const basta = biz({
    name: 'Bašta i Dom', industry: 'retail_general', siteType: 'physical_store', tagline: 'Ručno rađene sveće, keramika i dekor za dom',
    description: 'Mala porodična radnja i online prodavnica predmeta za dom.', phone: '+381 34 000 0005', email: 'prodaja@basta-dom.example',
    address: 'Ogledna 5', city: 'Kragujevac', hours: hours(['10:00', '19:00'], ['10:00', '14:00']), brandColor: '#5f7a3a',
  }, {
    categories: ['Sveće', 'Keramika', 'Tekstil'],
    products: [prod('Sveća lavanda', 1200, 'Sveće', 'physical', 25, 'Sojina sveća sa mirisom lavande, 200 g.'), prod('Keramička šolja', 1800, 'Keramika', 'physical', 8, 'Ručno oslikana šolja, 300 ml.'),
      prod('Laneni stolnjak', 4900, 'Tekstil', 'physical', 2, 'Stolnjak od lana, 140×180 cm.'), prod('Vaza od gline', 3500, 'Keramika', 'physical', 0, 'Ručno rađena vaza.'),
      prod('Set podmetača', 1500, 'Tekstil', 'physical', 14, '')],
    services: [svc('Poklon pakovanje', 300, null, 'Usluge', 'Pakovanje kupljenog proizvoda u poklon kutiju.')],
    facts: [fact('faq', 'Koliko traje dostava?', 'Dostava kurirskom službom traje 1 do 3 radna dana.'), fact('policy', 'Povraćaj robe', 'Neoštećenu robu možete vratiti u roku od 14 dana od prijema.'),
      fact('policy', 'Dostava', 'Dostava je besplatna za porudžbine preko 8.000 RSD.'), fact('story', 'Ručni rad', 'Svaki komad pravimo ručno u našoj radionici.')],
    conversations: [
      conv('instagram', 'Marko P.', 'open', true, [['customer', 'Da li vaza od gline može da se poruči?', 50]]),
      conv('facebook', 'Sanja D.', 'open', false, [['customer', 'Koliko košta dostava do Niša?', 300]]),
      conv('email', 'Petar S.', 'resolved', false, [['customer', 'Stigla je šolja, prelepa je!', 5000], ['owner', 'Hvala vam puno, drago nam je!', 4900]]),
    ],
  });
  const ucionica = biz({
    name: 'Učionica Plus', industry: 'digital_education', siteType: 'digital_store', tagline: 'Praktični digitalni vodiči za male biznise',
    description: 'Elektronski priručnici i šabloni za vođenje malog biznisa.', phone: '', email: 'podrska@ucionica-plus.example', address: '', city: '',
    hours: hours(null, null), brandColor: '#2952e3',
  }, {
    categories: ['Vodiči', 'Šabloni'],
    products: [prod('Vodič: Prvih 100 kupaca', 990, 'Vodiči', 'digital', null, 'PDF vodič (sintetički primer).'), prod('Šablon: Mesečni budžet', 590, 'Šabloni', 'digital', null, 'Tabela za planiranje budžeta (sintetički primer).')],
    facts: [fact('faq', 'U kom formatu su vodiči?', 'Vodiči su u PDF formatu, a šabloni kao tabele.')],
    conversations: [conv('web', 'Nikola V.', 'open', true, [['customer', 'Da li vodič ima primere za salone?', 90]])],
  });

  // The first business already has a site with two saved versions, so the builder can be explored immediately.
  const [first] = proposals(salon);
  const v1 = { id: uid(), n: 1, createdAt: minsAgo(2880), note: `Izabran predlog: ${first.name}`, doc: first.doc };
  const v2doc = structuredClone(first.doc);
  const hero2 = v2doc.pages[0].sections.find((s) => s.type === 'hero');
  if (hero2) hero2.props.ctaLabel = 'Zakažite termin danas';
  const v2 = { id: uid(), n: 2, createdAt: minsAgo(1440), note: 'Promenjen tekst dugmeta na početnoj', doc: v2doc };
  salon.site = { draft: structuredClone(v2doc), base: 2, versions: [v1, v2] };
  for (const b of [salon, basta, ucionica]) b.log.unshift({ id: uid(), at: nowIso(), actor: 'Sistem', text: 'Učitani su početni demo podaci.' });
  return { v: 1, theme: 'system', activeId: salon.id, businesses: [salon, basta, ucionica] };
}
