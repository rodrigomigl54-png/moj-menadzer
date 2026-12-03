import type { BrainSnapshot } from '../brain/snapshot.js';
import { DIRECTIONS, buildTheme, seedFrom, type Direction } from './design.js';
import type { SiteDoc, Section, Page } from './schema.js';

const INDUSTRY_COPY: Record<string, { hero: string; services: string; cta: string }> = {
  beauty: { hero: 'Nega i lepota', services: 'Tretmani i cene', cta: 'Zakažite termin' },
  restaurant: { hero: 'Ukusno, sveže, sa pažnjom', services: 'Meni i ponuda', cta: 'Rezervišite sto' },
  repair: { hero: 'Pouzdan servis', services: 'Usluge servisa', cta: 'Pošaljite upit' },
  agency: { hero: 'Rešenja za vaš posao', services: 'Usluge', cta: 'Pošaljite upit' },
  professional: { hero: 'Stručno i pouzdano', services: 'Usluge', cta: 'Zakažite konsultacije' },
  hotel: { hero: 'Dobrodošli', services: 'Smeštaj i ponuda', cta: 'Pošaljite upit za boravak' },
  digital_education: { hero: 'Naučite nešto novo', services: 'Kursevi', cta: 'Pogledajte ponudu' },
  digital_resources: { hero: 'Digitalni materijali spremni za preuzimanje', services: 'Ponuda', cta: 'Pogledajte ponudu' },
};
const copyFor = (industry: string, siteType: string) => INDUSTRY_COPY[industry] ?? (siteType === 'service'
  ? { hero: 'Dobrodošli', services: 'Usluge i cene', cta: 'Kontaktirajte nas' } : { hero: 'Dobrodošli u našu prodavnicu', services: 'Ponuda', cta: 'Pogledajte proizvode' });

let counter = 0;
const sid = (type: string) => `${type}-${(++counter).toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`.slice(0, 40);
export const newSectionId = sid;

/** Only statements that are true by construction (derived from configuration), never invented claims. */
function valuesItems(s: BrainSnapshot, siteType: string) {
  const items: { title: string; text: string }[] = [];
  if (s.services.some((x: any) => typeof x.price_minor === 'number')) items.push({ title: 'Cene unapred', text: 'Cene usluga su objavljene na sajtu.' });
  if (siteType !== 'service') items.push({ title: 'Online narudžbina', text: 'Poručite direktno sa sajta, plaćanje karticom ili pouzećem.' });
  if (siteType === 'digital_store') items.push({ title: 'Odmah dostupno', text: 'Link za preuzimanje stiže odmah nakon potvrđenog plaćanja.' });
  if (s.hours.length) items.push({ title: 'Jasno radno vreme', text: 'Radno vreme je uvek ažurno na sajtu.' });
  items.push({ title: 'Brz odgovor', text: 'Pišite nam kroz chat ili formu — odgovaramo što pre.' });
  return items.slice(0, 4);
}

export function generateSite(s: BrainSnapshot, siteType: SiteDoc['siteType'], d: Direction, variantIndex = 0): SiteDoc {
  const copy = copyFor(s.industry, siteType);
  const city = s.address?.city as string | undefined;
  const store = siteType !== 'service';
  const theme = buildTheme(d, s.brand.primaryColor);
  const seed = seedFrom(s.name + d.key);
  const heroHeading = s.tagline ?? `${copy.hero}${city ? ` — ${city}` : ''}`;
  const heroSub = s.description ?? (store ? 'Pogledajte ponudu i poručite online.' : 'Pogledajte naše usluge, cene i radno vreme.');
  const svcItems = s.services.map((x: any) => ({ title: x.name, text: x.description ?? (x.duration_min ? `Trajanje: ${x.duration_min} min` : undefined), priceMinor: x.price_minor, currency: x.currency, factId: x.factId }));
  const altVar = (t: keyof typeof import('./schema.js').VARIANTS, opts: string[]) => opts[(variantIndex) % opts.length];

  const hero: Section = { id: sid('hero'), type: 'hero', variant: d.heroVariant, props: { heading: heroHeading.slice(0, 120), subheading: heroSub.slice(0, 300), ctaLabel: store ? 'Pogledajte proizvode' : copy.cta, ctaTarget: store ? 'products' : 'contact', artSeed: seed, factIds: [s.facts.find((f) => f.category === 'identity' && f.key === 'tagline')?.id, s.facts.find((f) => f.category === 'identity' && f.key === 'description')?.id].filter(Boolean) as string[] } };
  const services: Section | null = svcItems.length ? { id: sid('services'), type: 'services', variant: d.servicesVariant, props: { heading: copy.services, items: svcItems.slice(0, 6) } } : null;
  const products: Section = { id: sid('products'), type: 'products', variant: altVar('products', ['grid', 'featured', 'list']), props: { heading: siteType === 'digital_store' ? 'Digitalni proizvodi' : 'Izdvojeno iz ponude', limit: 8 } };
  const values: Section = { id: sid('values'), type: 'values', variant: altVar('values', ['icons', 'numbered']), props: { heading: 'Zašto kod nas', items: valuesItems(s, siteType) } };
  const hours: Section | null = s.hours.length ? { id: sid('hours'), type: 'hours', variant: 'table', props: { heading: 'Radno vreme', factIds: s.hours.map((h: any) => h.factId) } } : null;
  const contact: Section = { id: sid('contact'), type: 'contact', variant: altVar('contact', ['card', 'split']), props: { heading: 'Kontakt', subheading: 'Tu smo za sva pitanja.' } };
  const faq: Section | null = s.faq.length ? { id: sid('faq'), type: 'faq', variant: 'accordion', props: { heading: 'Česta pitanja', items: s.faq.map((f: any) => ({ title: f.q, text: f.a, factId: f.factId })) } } : null;
  const cta: Section = { id: sid('cta'), type: 'cta', variant: altVar('cta', ['band', 'card']), props: { heading: store ? 'Spremni za kupovinu?' : 'Imate pitanje ili želite termin?', ctaLabel: store ? 'Na prodavnicu' : copy.cta, ctaTarget: store ? 'products' : 'inquiry' } };
  const about: Section | null = s.description ? { id: sid('about'), type: 'about', variant: 'split', props: { heading: 'O nama', body: s.description, artSeed: seed + 7 } } : null;
  const gallery: Section = { id: sid('gallery'), type: 'gallery', variant: 'mosaic', props: { heading: 'Atmosfera', artSeed: seed + 13 } };
  const inquiry: Section = { id: sid('inquiry'), type: 'inquiry', variant: 'form', props: { heading: 'Pošaljite upit', subheading: 'Odgovaramo u najkraćem roku.' } };
  const policies: Section = { id: sid('policies'), type: 'policies', variant: 'list', props: { heading: 'Uslovi kupovine i pravila' } };

  const orderings: (Section | null)[][] = store
    ? [[hero, products, values, about, hours, cta, contact], [hero, about, products, faq, values, contact], [hero, products, cta, values, faq, hours, contact]]
    : [[hero, services, values, hours, faq, cta, contact], [hero, about, services, gallery, hours, contact], [hero, services, cta, faq, values, hours, contact]];
  const home: Page = { id: 'home', slug: '', title: 'Početna', navLabel: 'Početna', sections: orderings[variantIndex % 3].filter(Boolean) as Section[] };
  const pages: Page[] = [home];
  if (store) pages.push({ id: 'shop', slug: 'prodavnica', title: 'Prodavnica', navLabel: 'Prodavnica', sections: [{ id: sid('hero'), type: 'hero', variant: 'minimal', props: { heading: 'Prodavnica', subheading: 'Sva ponuda na jednom mestu.' } }, { ...products, id: sid('products'), variant: 'grid', props: { heading: 'Svi proizvodi', limit: 48 } }] });
  else if (services) pages.push({ id: 'services', slug: 'usluge', title: copy.services, navLabel: 'Usluge', sections: [{ id: sid('hero'), type: 'hero', variant: 'minimal', props: { heading: copy.services } }, { ...services, id: sid('services'), props: { ...services.props, items: svcItems } }] });
  pages.push({ id: 'contact', slug: 'kontakt', title: 'Kontakt', navLabel: 'Kontakt', sections: [{ ...contact, id: sid('contact') }, ...(hours ? [{ ...hours, id: sid('hours') }] : []), inquiry] });
  if (store) pages.push({ id: 'terms', slug: 'uslovi', title: 'Uslovi kupovine', navLabel: 'Uslovi', sections: [policies] });

  const title = `${s.name}${city ? ` | ${city}` : ''}`.slice(0, 70);
  const description = (s.description ?? `${s.name} — ${store ? 'online prodavnica' : copy.services.toLowerCase()}${city ? `, ${city}` : ''}. Radno vreme, kontakt i ${store ? 'ponuda' : 'cene'}.`).slice(0, 165);
  return { schemaVersion: 1, siteType, lang: 'sr-Latn', meta: { title, description, businessName: s.name }, theme, pages, features: { cart: store, chat: true, voice: false } };
}

/** Three distinct proposals; the first is recommended (best fit for the industry), with an honest rationale. */
export function generateProposals(s: BrainSnapshot, siteType: SiteDoc['siteType']) {
  const fit = DIRECTIONS.filter((d) => d.fits.includes(s.industry));
  const ranked = [...fit, ...DIRECTIONS.filter((d) => !fit.includes(d))];
  const chosen = [ranked[0], ranked[1] ?? ranked[2], DIRECTIONS.find((d) => d.mode !== ranked[0].mode && !fit.slice(0, 2).includes(d)) ?? ranked[3]];
  return chosen.map((d, i) => ({
    direction: d, recommended: i === 0, document: generateSite(s, siteType, d, i),
    rationale: `${d.sr}: ${d.description}${fit.includes(d) ? ` Pravac se često koristi u delatnosti „${s.industry}”.` : ' Kontrastna alternativa da biste uporedili stil.'}${s.brand.primaryColor ? ' Primenjena je vaša boja brenda (prilagođena za čitljivost).' : ''}`,
  }));
}
