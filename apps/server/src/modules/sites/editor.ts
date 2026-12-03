/**
 * Natural-language (Serbian) site editing → structured patch operations.
 * Deterministic rule parser (no language model available locally). Unrecognised instructions are reported, never guessed.
 */
import { normalize } from '../../lib/text.js';
import { siteDocSchema, SECTION_TYPES, SECTION_SR, VARIANTS, type SiteDoc, type Section, type SectionType } from './schema.js';
import { DIRECTIONS, buildTheme, normalizeTheme } from './design.js';
import { newSectionId } from './generator.js';

export type PatchOp =
  | { op: 'setMeta'; field: 'title' | 'description'; value: string }
  | { op: 'setTheme'; patch: Record<string, unknown> }
  | { op: 'setDirection'; direction: string }
  | { op: 'setSectionProp'; sectionId: string; prop: string; value: unknown }
  | { op: 'setVariant'; sectionId: string; variant: string }
  | { op: 'addSection'; pageId: string; type: SectionType; index?: number }
  | { op: 'removeSection'; sectionId: string }
  | { op: 'moveSection'; sectionId: string; delta: number }
  | { op: 'setFeature'; feature: 'chat' | 'voice'; value: boolean };

const COLORS: Record<string, string> = { plav: '#1f5fbf', tamnoplav: '#1d3d6e', zelen: '#2f7d32', crven: '#b3261e', narandz: '#d9620b', ljubicast: '#6d28d9', roze: '#d63384', pink: '#d63384',
  zut: '#b88a00', braon: '#7a4b2a', crn: '#111111', siv: '#4b5563', tirkiz: '#0f8a7e', zlat: '#b8955a', bordo: '#7f1d1d', maslinast: '#5f7a3a' };
const SECTION_WORDS: [RegExp, SectionType][] = [[/(faq|pitanj)/, 'faq'], [/(radno vreme|radnog vremena)/, 'hours'], [/kontakt/, 'contact'], [/(galerij|slik)/, 'gallery'], [/(proizvod|prodavnic)/, 'products'],
  [/(uslug|cenovnik|cene)/, 'services'], [/(o nama|o sebi)/, 'about'], [/(zasto|prednost|vrednost)/, 'values'], [/(poziv|cta|dugme za akciju)/, 'cta'], [/(form|upit)/, 'inquiry'], [/(uslov|pravil)/, 'policies'], [/(uvod|hero|naslovn)/, 'hero']];
const quoted = (s: string) => s.match(/["„“”'«»](.+?)["„“”'«»]/)?.[1];

function sectionTypeIn(n: string): SectionType | undefined { return SECTION_WORDS.find(([re]) => re.test(n))?.[1]; }
function findSection(doc: SiteDoc, type: SectionType, pageId?: string) {
  for (const p of doc.pages) { if (pageId && p.id !== pageId) continue; const s = p.sections.find((x) => x.type === type); if (s) return { page: p, section: s }; }
  return undefined;
}

export interface ParseResult { ops: PatchOp[]; explanation: string[]; unrecognized: string[] }

export function parseInstruction(doc: SiteDoc, instruction: string, pageId = 'home'): ParseResult {
  const ops: PatchOp[] = []; const explanation: string[] = []; const unrecognized: string[] = [];
  const parts = instruction.split(/(?:\.\s+|\n|;|\s+i\s+(?=(?:promeni|dodaj|ukloni|obrisi|obriši|pomeri|premesti|stavi|napravi|ukljuci|uključi|iskljuci|isključi)))/i).map((x) => x.trim()).filter(Boolean);
  for (const raw of parts) {
    const n = normalize(raw);
    const q = quoted(raw);
    const before = ops.length;
    // colour
    const hex = raw.match(/#[0-9a-fA-F]{6}\b/)?.[0];
    const colorWord = Object.keys(COLORS).find((c) => n.includes(c));
    if (/(boj|nijans|akcent)/.test(n) && (hex || colorWord)) {
      const target = /akcent/.test(n) ? 'accent' : /pozadin/.test(n) ? 'bg' : 'primary';
      ops.push({ op: 'setTheme', patch: { colors: { [target]: (hex ?? COLORS[colorWord!]).toLowerCase() } } });
      explanation.push(`Boja (${target === 'primary' ? 'glavna' : target === 'accent' ? 'akcent' : 'pozadina'}) → ${hex ?? colorWord}; kontrast se automatski proverava.`);
    } else if (/(tamn).*(tem|rezim|dizajn|pozadin)|dark/.test(n)) { ops.push({ op: 'setDirection', direction: 'tamno' }); explanation.push('Prebacivanje na tamni stil.'); }
    else if (/(svetl).*(tem|rezim|pozadin)/.test(n) && doc.theme.mode === 'dark') { ops.push({ op: 'setDirection', direction: 'moderno' }); explanation.push('Prebacivanje na svetli stil.'); }
    else if (/(stil|dizajn|izgled)/.test(n) && DIRECTIONS.some((d) => n.includes(normalize(d.key)) || n.includes(normalize(d.sr.split(' ')[0])))) {
      const d = DIRECTIONS.find((d) => n.includes(normalize(d.key)) || n.includes(normalize(d.sr.split(' ')[0])))!;
      ops.push({ op: 'setDirection', direction: d.key }); explanation.push(`Dizajnerski pravac → ${d.sr}.`);
    }
    else if (/font|slova|tipograf/.test(n) && /(serif|klasic|elegant)/.test(n) && !/sans/.test(n)) { ops.push({ op: 'setTheme', patch: { fonts: { heading: 'serif' } } }); explanation.push('Naslovi serifnim fontom.'); }
    else if (/font|slova|tipograf/.test(n) && /(sans|moderan|jednostav)/.test(n)) { ops.push({ op: 'setTheme', patch: { fonts: { heading: 'sans', body: 'sans' } } }); explanation.push('Moderan sans-serif font.'); }
    else if (/(vec|krupn).*(slov|tekst|font)/.test(n)) { ops.push({ op: 'setTheme', patch: { scale: Math.min(1.3, +(doc.theme.scale + 0.1).toFixed(2)) } }); explanation.push('Veća slova.'); }
    else if (/(manj|sitn).*(slov|tekst|font)/.test(n)) { ops.push({ op: 'setTheme', patch: { scale: Math.max(0.85, +(doc.theme.scale - 0.1).toFixed(2)) } }); explanation.push('Manja slova.'); }
    else if (/(zaobljen|obl)/.test(n)) { ops.push({ op: 'setTheme', patch: { radius: Math.min(28, doc.theme.radius + 8) } }); explanation.push('Zaobljeniji uglovi.'); }
    else if (/(ostr|uglast|kockast)/.test(n)) { ops.push({ op: 'setTheme', patch: { radius: Math.max(0, doc.theme.radius - 8) } }); explanation.push('Oštriji uglovi.'); }
    else if (/(vise prostora|prozracn|razmak)/.test(n)) { ops.push({ op: 'setTheme', patch: { density: 'airy' } }); explanation.push('Više prostora između sekcija.'); }
    else if (/(zbijen|kompakt|manje prostora)/.test(n)) { ops.push({ op: 'setTheme', patch: { density: 'compact' } }); explanation.push('Kompaktniji raspored.'); }
    else if (/(podnaslov|opis ispod)/.test(n) && q) {
      const h = findSection(doc, 'hero', pageId) ?? findSection(doc, 'hero');
      if (h) { ops.push({ op: 'setSectionProp', sectionId: h.section.id, prop: 'subheading', value: q }); explanation.push(`Podnaslov → „${q}”.`); }
    }
    else if (/(naslov)/.test(n) && q && !/(seo|stranic|meta)/.test(n)) {
      const t = sectionTypeIn(n.replace(/naslov\w*/, '')) ?? 'hero';
      const h = findSection(doc, t, pageId) ?? findSection(doc, t);
      if (h) { ops.push({ op: 'setSectionProp', sectionId: h.section.id, prop: 'heading', value: q }); explanation.push(`Naslov sekcije „${SECTION_SR[t]}” → „${q}”.`); }
    }
    else if (/(seo|meta|naslov stranic)/.test(n) && q) { const f = /opis/.test(n) ? 'description' : 'title'; ops.push({ op: 'setMeta', field: f, value: q }); explanation.push(`SEO ${f === 'title' ? 'naslov' : 'opis'} → „${q}”.`); }
    else if (/(dugm)/.test(n) && q) {
      const h = findSection(doc, 'hero', pageId) ?? findSection(doc, 'hero');
      if (h) { ops.push({ op: 'setSectionProp', sectionId: h.section.id, prop: 'ctaLabel', value: q }); explanation.push(`Tekst dugmeta → „${q}”.`); }
    }
    else if (/(dodaj|ubaci|napravi)/.test(n) && sectionTypeIn(n)) {
      const t = sectionTypeIn(n)!;
      const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0];
      if (page.sections.some((s) => s.type === t) && t !== 'cta') explanation.push(`Sekcija „${SECTION_SR[t]}” već postoji na stranici — nije dodata ponovo.`);
      else { ops.push({ op: 'addSection', pageId: page.id, type: t }); explanation.push(`Dodata sekcija „${SECTION_SR[t]}”.`); }
    }
    else if (/(ukloni|obrisi|izbaci|skloni)/.test(n) && sectionTypeIn(n)) {
      const t = sectionTypeIn(n)!; const f = findSection(doc, t, pageId);
      if (f) { ops.push({ op: 'removeSection', sectionId: f.section.id }); explanation.push(`Uklonjena sekcija „${SECTION_SR[t]}”.`); } else explanation.push(`Sekcija „${SECTION_SR[t]}” ne postoji na ovoj stranici.`);
    }
    else if (/(pomeri|premesti|stavi)/.test(n) && sectionTypeIn(n)) {
      const t = sectionTypeIn(n)!; const f = findSection(doc, t, pageId);
      if (f) { const delta = /(gore|iznad|vise|ranije|na pocetak|prv)/.test(n) ? (/(na pocetak|prv)/.test(n) ? -20 : -1) : /(na kraj|posled)/.test(n) ? 20 : 1; ops.push({ op: 'moveSection', sectionId: f.section.id, delta }); explanation.push(`Sekcija „${SECTION_SR[t]}” pomerena ${delta < 0 ? 'naviše' : 'naniže'}.`); }
    }
    else if (/(raspored|izgled|varijant|prikaz)/.test(n) && sectionTypeIn(n)) {
      const t = sectionTypeIn(n)!; const f = findSection(doc, t, pageId) ?? findSection(doc, t);
      if (f) { const vs = VARIANTS[t]; const next = vs[(vs.indexOf(f.section.variant) + 1) % vs.length]; ops.push({ op: 'setVariant', sectionId: f.section.id, variant: next }); explanation.push(`Novi raspored sekcije „${SECTION_SR[t]}”: ${next}.`); }
    }
    else if (/(chat|cet)/.test(n) && /(ukljuc|iskljuc|ukloni|dodaj|sakrij)/.test(n)) { const v = !/(iskljuc|ukloni|sakrij)/.test(n); ops.push({ op: 'setFeature', feature: 'chat', value: v }); explanation.push(`Chat ${v ? 'uključen' : 'isključen'}.`); }
    else if (/(glas|voice)/.test(n) && /(ukljuc|iskljuc|ukloni|dodaj)/.test(n)) { const v = !/(iskljuc|ukloni)/.test(n); ops.push({ op: 'setFeature', feature: 'voice', value: v }); explanation.push(`Glasovni asistent ${v ? 'uključen' : 'isključen'} na sajtu.`); }
    if (ops.length === before && !explanation.some((x) => x.includes('već postoji') || x.includes('ne postoji'))) unrecognized.push(raw);
  }
  return { ops, explanation, unrecognized };
}

function deepMerge(a: any, b: any): any { if (typeof b !== 'object' || b === null || Array.isArray(b)) return b; const o = { ...a }; for (const k of Object.keys(b)) o[k] = deepMerge(a?.[k], b[k]); return o; }

function blankSection(type: SectionType, doc: SiteDoc): Section {
  const id = newSectionId(type);
  const H: Record<SectionType, string> = { hero: doc.meta.businessName, services: 'Usluge i cene', products: 'Proizvodi', about: 'O nama', values: 'Zašto kod nas', hours: 'Radno vreme', contact: 'Kontakt', faq: 'Česta pitanja', cta: 'Javite nam se', gallery: 'Galerija', policies: 'Uslovi i pravila', inquiry: 'Pošaljite upit' };
  const s: Section = { id, type, variant: VARIANTS[type][0], props: { heading: H[type] } };
  if (type === 'cta') Object.assign(s.props, { ctaLabel: 'Kontakt', ctaTarget: 'inquiry' });
  if (type === 'gallery' || type === 'about') s.props.artSeed = Math.floor(Math.random() * 1e6);
  if (type === 'products') s.props.limit = 8;
  if (type === 'about') s.props.body = '';
  return s;
}

export function applyOps(doc: SiteDoc, ops: PatchOp[], fill?: (s: Section) => Section): SiteDoc {
  let d: SiteDoc = structuredClone(doc);
  const locate = (id: string) => { for (const p of d.pages) { const i = p.sections.findIndex((s) => s.id === id); if (i >= 0) return { p, i }; } throw new Error(`Sekcija ${id} ne postoji.`); };
  for (const o of ops) {
    switch (o.op) {
      case 'setMeta': d.meta[o.field] = o.value; break;
      case 'setTheme': d.theme = normalizeTheme(deepMerge(d.theme, o.patch)); break;
      case 'setDirection': { const dir = DIRECTIONS.find((x) => x.key === o.direction); if (!dir) throw new Error('Nepoznat pravac.'); d.theme = buildTheme(dir, d.theme.direction === o.direction ? undefined : undefined); break; }
      case 'setSectionProp': { const { p, i } = locate(o.sectionId); (p.sections[i].props as any)[o.prop] = o.value; break; }
      case 'setVariant': { const { p, i } = locate(o.sectionId); if (!VARIANTS[p.sections[i].type].includes(o.variant)) throw new Error('Nepoznata varijanta.'); p.sections[i].variant = o.variant; break; }
      case 'addSection': { const p = d.pages.find((x) => x.id === o.pageId); if (!p) throw new Error('Stranica ne postoji.'); let s = blankSection(o.type, d); if (fill) s = fill(s); const at = o.index ?? Math.max(1, p.sections.length - (p.sections.at(-1)?.type === 'contact' ? 1 : 0)); p.sections.splice(at, 0, s); break; }
      case 'removeSection': { const { p, i } = locate(o.sectionId); if (p.sections[i].type === 'hero' && i === 0 && p.id === 'home') throw new Error('Uvodna sekcija početne stranice ne može se ukloniti.'); p.sections.splice(i, 1); break; }
      case 'moveSection': { const { p, i } = locate(o.sectionId); const to = Math.max(p.sections[0]?.type === 'hero' ? 1 : 0, Math.min(p.sections.length - 1, i + o.delta)); const [s] = p.sections.splice(i, 1); p.sections.splice(to, 0, s); break; }
      case 'setFeature': d.features[o.feature] = o.value; break;
    }
  }
  const r = siteDocSchema.safeParse(d);
  if (!r.success) throw new Error(`Izmena bi napravila neispravan sajt: ${r.error.issues[0]?.path.join('.')} ${r.error.issues[0]?.message}`);
  return r.data;
}
export const patchOpSchemaTypes = SECTION_TYPES;
