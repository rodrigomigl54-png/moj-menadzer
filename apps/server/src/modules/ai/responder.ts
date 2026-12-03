/**
 * Deterministic, grounded customer-facing responder.
 * NOT a language model: it classifies intent with keyword rules and composes answers ONLY from confirmed Business Brain facts.
 * When nothing confirmed matches, it says so and hands over to the owner. It never invents prices, hours or policies.
 */
import { normalize, formatMoney } from '../../lib/text.js';
import { DAY_SR, type BrainSnapshot } from '../brain/brain.js';

export const DETERMINISTIC_LABEL = 'Lokalni deterministički režim — nije jezički model';
export interface GroundedAnswer { intent: string; text: string; grounded: boolean; factIds: string[]; handover: boolean }

const INTENTS: [string, RegExp][] = [
  ['human', /(covek|osob|vlasnik|razgovarati sa nekim|operater|zivim)/],
  ['hours', /(radno vreme|kada radite|do kada|od kada|otvoreno|zatvoreno|radite li|vikend|subot|nedelj|praznik)/],
  ['location', /(adres|gde se nalazite|lokacij|kako da dodjem|gde ste|parking)/],
  ['contact', /(telefon|broj|email|mejl|kontakt|pozovem)/],
  ['price', /(cena|cene|kosta|kolko|koliko|cenovnik|dinara|rsd|eur)/],
  ['services', /(usluge|usluga|sta radite|nudite|ponuda|proizvod|imate li)/],
  ['booking', /(zakaz|termin|rezerv|slobodn)/],
  ['order', /(porudz|narudz|naruci|dostav|isporuk|posiljk)/],
  ['greeting', /^(zdravo|cao|dobar dan|dobro jutro|dobro vece|pozdrav|hej|hello|hi)\b/],
  ['thanks', /(hvala|zahvaljujem)/],
];

export function classify(text: string): string {
  const n = normalize(text);
  for (const [k, re] of INTENTS) if (re.test(n)) return k;
  return 'unknown';
}

function fmtHours(s: BrainSnapshot) {
  return s.hours.map((h: any) => `${DAY_SR[h.day]}: ${h.closed ? 'zatvoreno' : `${h.open}–${h.close}`}`).join(', ');
}

export function answer(s: BrainSnapshot, text: string): GroundedAnswer {
  const intent = classify(text);
  const n = normalize(text);
  const handover = (t: string): GroundedAnswer => ({ intent, text: t, grounded: false, factIds: [], handover: true });
  const ok = (t: string, factIds: (string | undefined)[]): GroundedAnswer => ({ intent, text: t, grounded: true, factIds: factIds.filter(Boolean) as string[], handover: false });
  const fact = (c: string, k: string) => s.facts.find((f) => f.category === c && f.key === k);

  // FAQ first: confirmed Q/A with token overlap.
  const words = n.split(/[^a-z0-9]+/).filter((w) => w.length > 3);
  const faqHit = s.faq.map((f: any) => ({ f, score: words.filter((w) => normalize(f.q).includes(w)).length })).sort((a, b) => b.score - a.score)[0];
  if (faqHit && faqHit.score >= 2) return ok(faqHit.f.a, [faqHit.f.factId]);

  switch (intent) {
    case 'greeting': return ok(`Dobar dan! Ovde ${s.name}. Kako mogu da pomognem? Mogu da vam kažem radno vreme, adresu, usluge i cene.`, []);
    case 'thanks': return ok('Hvala vama! Tu sam ako vam još nešto treba.', []);
    case 'hours': return s.hours.length ? ok(`Radno vreme: ${fmtHours(s)}.`, s.hours.map((h: any) => h.factId)) : handover('Nemam potvrđeno radno vreme. Prosleđujem pitanje vlasniku.');
    case 'location': return s.address ? ok(`Nalazimo se na adresi: ${s.address.text}${s.address.city ? `, ${s.address.city}` : ''}.`, [fact('location', 'address')?.id]) : handover('Nemam potvrđenu adresu. Prosleđujem pitanje vlasniku.');
    case 'contact': {
      const parts = [s.phone && `telefon ${s.phone}`, s.email && `email ${s.email}`].filter(Boolean);
      return parts.length ? ok(`Možete nas kontaktirati: ${parts.join(', ')}.`, [fact('contact', 'phone')?.id, fact('contact', 'email')?.id]) : handover('Nemam potvrđene kontakt podatke. Ostavite svoj kontakt i vlasnik će vam se javiti.');
    }
    case 'price': case 'services': {
      const named = s.services.filter((sv: any) => normalize(sv.name).split(/\s+/).some((w: string) => w.length > 3 && n.includes(w)));
      const list = (named.length ? named : s.services).slice(0, 6);
      if (!list.length) return handover('Nemam potvrđen spisak usluga i cena. Prosleđujem pitanje vlasniku.');
      const txt = list.map((sv: any) => `${sv.name}${typeof sv.price_minor === 'number' ? ` — ${formatMoney(sv.price_minor, sv.currency)}` : ' — cena na upit'}`).join('; ');
      return ok(`${named.length ? '' : 'Naše usluge: '}${txt}.`, list.map((sv: any) => sv.factId));
    }
    case 'booking': return handover(`Rado ćemo vas zakazati. Ostavite ime, kontakt i željeni termin — vlasnik potvrđuje termin lično.${s.phone ? ` Možete i pozvati ${s.phone}.` : ''}`);
    case 'order': return handover('Za pitanja o narudžbini, pošaljite broj narudžbine — prosleđujem vlasniku da proveri status.');
    case 'human': return handover('Prosleđujem razgovor vlasniku. Javiće vam se što pre.');
    default: return handover('Nisam siguran da imam tačnu informaciju o tome. Prosleđujem pitanje vlasniku da vam odgovori.');
  }
}
