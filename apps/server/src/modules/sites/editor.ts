/**
 * Natural-language site editing (Serbian + a set of English equivalents) → structured patch operations.
 *
 * This is a DETERMINISTIC RULE PARSER, not a language model. It recognises a fixed, documented set of intents.
 * Every clause of an instruction gets exactly one outcome:
 *   ok           – understood; produces patch ops
 *   noop         – understood, but nothing needs to change (e.g. the section already exists)
 *   ambiguous    – understood partially; the owner must clarify (nothing is applied)
 *   unsupported  – understood, but the builder cannot do it yet (nothing is applied)
 *   refused      – understood, but unsafe/not allowed (nothing is applied)
 *   unrecognized – not understood (nothing is applied)
 * An instruction is only `safe` to apply when every clause is `ok` or `noop`; otherwise callers must not apply any op
 * (no partial application of half-understood multi-step instructions). Unknown text is reported, never guessed.
 */
import { normalize } from '../../lib/text.js';
import { siteDocSchema, SECTION_TYPES, SECTION_SR, VARIANTS, type SiteDoc, type Section, type SectionType, type Page } from './schema.js';
import { DIRECTIONS, buildTheme, normalizeTheme, inferBrandColor, type Direction } from './design.js';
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

export type ClauseStatus = 'ok' | 'noop' | 'ambiguous' | 'unsupported' | 'refused' | 'unrecognized';
export type ClauseCategory = 'design' | 'content' | 'section' | 'image' | 'feature' | 'other';
export interface ClauseOutcome { text: string; status: ClauseStatus; category: ClauseCategory; ops: PatchOp[]; message: string }
export interface ParseResult {
  ops: PatchOp[]; explanation: string[]; unrecognized: string[];
  /** Messages for clauses that were understood but need clarification, are unsupported or were refused. */
  clarifications: string[];
  outcomes: ClauseOutcome[];
  /** True only when every clause was understood and can be applied. Callers must not apply `ops` otherwise. */
  safe: boolean;
}
/** Optional context the parser may use to resolve targets (never required; no catalog writes happen here). */
export interface ParseContext { products?: { id: string; name: string }[] }

// ── colour lexicon (normalised, diacritics removed). Order matters: compound/specific names first. ──
export const COLOR_LEXICON: { re: RegExp; hex: string; sr: string }[] = [
  { re: /\b(tamnoplav\w*|teget\w*|navy|dark blue)/, hex: '#1d3d6e', sr: 'tamnoplava' },
  { re: /\b(svetloplav\w*|nebeskoplav\w*|light blue|sky blue)/, hex: '#3b82c4', sr: 'svetloplava' },
  { re: /\b(tamnozelen\w*|smaragd\w*|emerald|dark green)/, hex: '#1f5f3a', sr: 'tamnozelena' },
  { re: /\b(svetlozelen\w*|light green)/, hex: '#3fa66b', sr: 'svetlozelena' },
  { re: /\b(mint\w*)/, hex: '#2e9e83', sr: 'mint' },
  { re: /\b(maslinast\w*|olive)/, hex: '#5f7a3a', sr: 'maslinasta' },
  { re: /\b(tirkiz\w*|turquoise|teal)/, hex: '#0f8a7e', sr: 'tirkizna' },
  { re: /\b(tamnocrven\w*|bordo|burgundy|maroon|dark red)/, hex: '#7f1d1d', sr: 'bordo' },
  { re: /\b(crven\w*|red)\b/, hex: '#b3261e', sr: 'crvena' },
  { re: /\b(narandz\w*|orange)/, hex: '#d9620b', sr: 'narandžasta' },
  { re: /\b(koral\w*|coral)/, hex: '#e0674f', sr: 'koral' },
  { re: /\b(lila|lavand\w*|lavender|lilac)/, hex: '#8b6cc1', sr: 'lila' },
  { re: /\b(ljubicast\w*|purple|violet)/, hex: '#6d28d9', sr: 'ljubičasta' },
  { re: /\b(roze|pink|ruzicast\w*)/, hex: '#d63384', sr: 'roze' },
  { re: /\b(zlatn\w*|zlat\w*|gold\w*)/, hex: '#b8955a', sr: 'zlatna' },
  { re: /\b(zut\w*|yellow)/, hex: '#b88a00', sr: 'žuta' },
  { re: /\b(braon|smedj\w*|brown)/, hex: '#7a4b2a', sr: 'braon' },
  { re: /\b(krem|cream)\b/, hex: '#efe4cf', sr: 'krem' },
  { re: /\b(siv\w*|gr[ae]y)\b/, hex: '#4b5563', sr: 'siva' },
  { re: /\b(crn\w*|black)\b/, hex: '#111111', sr: 'crna' },
  { re: /\b(bel[aeiou]\w*|bel|white)\b/, hex: '#ffffff', sr: 'bela' },
  { re: /\b(plav\w*|blue)\b/, hex: '#1f5fbf', sr: 'plava' },
  { re: /\b(zelen\w*|green)\b/, hex: '#2f7d32', sr: 'zelena' },
];
/** Joins "tamno plava" / "tamno-plava" / "svetlo zelena" into one word so the lexicon sees the compound colour. */
const joinColorCompounds = (n: string) => n.replace(/\b(tamno|svetlo)[\s-]+(?=[a-z])/g, '$1');
export function colorFrom(n: string): { hex: string; label: string } | undefined {
  const hex = n.match(/#([0-9a-f]{6}|[0-9a-f]{3})\b/)?.[1];
  if (hex) return { hex: '#' + (hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex), label: '#' + hex };
  const j = joinColorCompounds(n);
  const c = COLOR_LEXICON.find((x) => x.re.test(j));
  return c && { hex: c.hex, label: c.sr };
}

// ── section vocabulary (Serbian + English). Order matters: more specific first. ──
const SECTION_WORDS: [RegExp, SectionType][] = [
  [/(\bfaq\b|pitanj|questions?\b)/, 'faq'],
  [/(radno vreme|radnog vremena|radnim vremenom|opening hours|working hours|\bhours\b)/, 'hours'],
  [/(galerij|gallery)/, 'gallery'],
  [/(kontakt form|forma? za upit|formu? za upit|\bupit|inquiry|contact form|\bform[aeiu]?\b)/, 'inquiry'],
  [/(kontakt|contact)/, 'contact'],
  [/(proizvod|prodavnic|katalog|\bproducts?\b|\bshop\b|catalog)/, 'products'],
  [/(uslug|cenovnik|\bcene\b|\bservices?\b|price list|pricing)/, 'services'],
  [/(o nama|o sebi|\babout\b)/, 'about'],
  [/(zasto mi|zasto kod nas|zasto|prednost|vrednost|why us|\bvalues\b|benefits)/, 'values'],
  [/(poziv na akciju|dugme za akciju|\bcta\b|call to action)/, 'cta'],
  [/(\buslov|pravil|policies|policy|\bterms\b)/, 'policies'],
  [/(uvod|\bhero\b|naslovn[aeiou]\b|naslovnu sekciju|\bbanner\b|\bheader\b)/, 'hero'],
];
/** Sections people ask for that do not exist in the schema yet (honest refusal instead of a wrong substitute). */
const UNSUPPORTED_SECTIONS: [RegExp, string][] = [
  [/(recenzij|utisc|utisak|testimonij|testimonial|\breviews?\b|ocene kupaca|iskustva kupaca)/, 'recenzije/utisci kupaca'],
  [/(\btim\b|\btima\b|\btimom\b|\bteam\b|zaposlen|osoblj|\bstaff\b)/, 'tim'],
  [/(\bmap[aeiu]\b|\bmap\b|google map)/, 'mapa'],
  [/(\bblog)/, 'blog'],
  [/(\bvideo|snimak)/, 'video'],
  [/(newsletter|bilten)/, 'newsletter'],
];
export function sectionTypeIn(n: string): SectionType | undefined { return SECTION_WORDS.find(([re]) => re.test(n))?.[1]; }
const sectionTypesIn = (n: string) => {
  const ts = SECTION_WORDS.filter(([re]) => re.test(n)).map(([, t]) => t);
  // "kontakt forma" / "contact form" is the inquiry form, not a second (contact) section
  return /(kontakt\w* form|contact form)/.test(n) ? ts.filter((t) => t !== 'contact') : ts;
};

// ── verbs ──
const V_ADD = /(\bdodaj|\bubaci|\bnapravi|\bkreiraj|\badd\b|\binsert\b|\bcreate\b|\binclude\b)/;
const V_REMOVE = /(\bukloni|\bobrisi|\bizbrisi|\bizbaci|\bskloni|\bsakrij|\bremove\b|\bdelete\b|\bdrop\b|\bhide\b)/;
const V_MOVE = /(\bpomeri|\bpremesti|\bmove\b|\b(stavi|put|place)\b.*\b(iznad|ispod|pre|posle|na pocetak|na vrh|na kraj|na dno|gore|dole|above|below|before|after|to the top|to the bottom|at the top|at the bottom|on top|first|last)\b)/;
const V_CHANGE = /(\bpromeni|\bizmeni|\bzameni|\bpostavi|\bstavi|\bnapisi|\bpreimenuj|\bchange\b|\bset\b|\bupdate\b|\breplace\b|\brename\b|\bmake\b|\bedit\b)/;
const SPLIT_VERBS = '(?:promeni|izmeni|zameni|postavi|dodaj|ubaci|ukloni|obrisi|obriši|izbrisi|izbriši|izbaci|skloni|pomeri|premesti|stavi|napravi|ukljuci|uključi|iskljuci|isključi|prikazi|prikaži|neka|change|set|add|remove|delete|move|put|make|turn|show|enable|disable|switch|use|rename|update)';
const SPLIT_RE = new RegExp(`(?:\\.\\s+|\\n|;|,?\\s+(?:i|and|pa|zatim|onda|then)\\s+(?=${SPLIT_VERBS}\\b)|,\\s*(?=${SPLIT_VERBS}\\b))`, 'i');

// quoted text: „…“ "…" «…» or '…' (single quotes only as a pair delimited by spaces/punctuation, so English apostrophes survive)
const QUOTE_RE = /["„“”«»]([^"„“”«»]+)["„“”«»]|(?:^|(?<=\s))'([^']+)'(?=\s|$|[.,;!?])/g;

function splitClauses(instruction: string): string[] {
  const quotes: string[] = [];
  const masked = instruction.replace(QUOTE_RE, (m) => { quotes.push(m); return `\u0000${quotes.length - 1}\u0000`; });
  return masked.split(SPLIT_RE).map((x) => x.replace(/\u0000(\d+)\u0000/g, (_m, i) => quotes[+i]).trim()).filter(Boolean);
}
const quotedIn = (raw: string) => { QUOTE_RE.lastIndex = 0; const m = QUOTE_RE.exec(raw); QUOTE_RE.lastIndex = 0; return m ? (m[1] ?? m[2])?.trim() : undefined; };

function sectionsOfType(page: Page | undefined, type: SectionType) { return page ? page.sections.filter((s) => s.type === type) : []; }
function pagesWith(doc: SiteDoc, type: SectionType) { return doc.pages.filter((p) => p.sections.some((s) => s.type === type)); }

const DIR_WORDS: { re: RegExp; key: string }[] = [
  { re: /\b(elegant\w*|otmen\w*|klasicn\w*|classy|sofisticiran\w*|sophisticated)/, key: 'elegantno' },
  { re: /\b(modern\w*|savremen\w*|contemporary|odlucn\w*|bold\w*)/, key: 'moderno' },
  { re: /\b(topl\w*|warm\w*|cozy|domac\w*|homey|rustic\w*|rusticn\w*)/, key: 'toplo' },
  { re: /\b(svez\w*|fresh\w*|pastel\w*|lagan\w*)/, key: 'sveze' },
  { re: /\b(minimal\w*|jednostavn\w*|simpl\w*|clean\w*|cistij\w*|cist izgled)/, key: 'minimalisticko' },
  { re: /\b(razigran\w*|vesel\w*|playful|fun\b|funnier|zabavn\w*|zivahn\w*|vibrant)/, key: 'razigrano' },
  { re: /\b(profesional\w*|professional\w*|ozbilj\w*|serious\w*|corporate|poslovn\w*)/, key: 'profesionalno' },
];
const LUXURY = /\b(luksuz\w*|luxur\w*|luxe|premium|upscale|ekskluziv\w*|exclusive)/;
const STYLE_WORD = /\b(stil\w*|dizajn\w*|izgled\w*|izgleda|style|design|look\w*|tem[aeiu]\b|theme|pravac|direction|neka (sajt )?(bude|izgleda)|make (it|the site|the website)|sajt\w* (bude|izgleda))/;
const dirByKey = (k: string) => DIRECTIONS.find((d) => d.key === k) as Direction;

// ── the parser ──
export function parseInstruction(doc: SiteDoc, instruction: string, pageId = 'home', ctx: ParseContext = {}): ParseResult {
  const outcomes: ClauseOutcome[] = [];
  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0];
  for (const raw of splitClauses(instruction)) outcomes.push(parseClause(doc, page, raw, ctx));
  if (!outcomes.length) outcomes.push({ text: instruction, status: 'unrecognized', category: 'other', ops: [], message: 'Prazna instrukcija.' });
  const ops = outcomes.flatMap((o) => o.ops);
  const explanation = outcomes.filter((o) => o.status === 'ok' || o.status === 'noop').map((o) => o.message);
  const unrecognized = outcomes.filter((o) => o.status === 'unrecognized').map((o) => o.text);
  const clarifications = outcomes.filter((o) => o.status === 'ambiguous' || o.status === 'unsupported' || o.status === 'refused').map((o) => o.message);
  const safe = outcomes.every((o) => o.status === 'ok' || o.status === 'noop');
  return { ops, explanation, unrecognized, clarifications, outcomes, safe };
}

/** Human summary for callers when nothing is applied. */
export function notAppliedMessage(r: ParseResult): string {
  if (r.safe) return r.ops.length ? 'Pregled izmena (nije primenjeno).' : 'Nije potrebna nijedna izmena.';
  const parts: string[] = [];
  if (r.clarifications.length) parts.push(r.clarifications.join(' '));
  if (r.unrecognized.length) parts.push(`Nisam prepoznao: „${r.unrecognized.join('”, „')}”.`);
  const okCount = r.outcomes.filter((o) => o.status === 'ok').length;
  if (okCount) parts.push('Ništa nije primenjeno, ni delovi koje sam razumeo — pošaljite naredbu bez nejasnog dela.');
  else parts.push('Ništa nije promenjeno. Primeri: „promeni boju u tamnoplavu”, „dodaj sekciju česta pitanja”, „promeni naslov u \"…\"”, „pomeri radno vreme gore”, „change the about text to \"…\"”.');
  return parts.join(' ');
}

function parseClause(doc: SiteDoc, page: Page, raw: string, ctx: ParseContext): ClauseOutcome {
  const q = quotedIn(raw);
  const n = normalize(raw.replace(QUOTE_RE, ' "" ')); // quoted text never triggers rules
  const R = (status: ClauseStatus, category: ClauseCategory, message: string, ops: PatchOp[] = []): ClauseOutcome => ({ text: raw, status, category, ops, message });
  const pageName = `„${page.title}”`;

  /** Resolve exactly one section of a type on the current page; otherwise explain why not. */
  const target = (t: SectionType): { section: Section } | { fail: ClauseOutcome } => {
    const here = sectionsOfType(page, t);
    if (here.length === 1) return { section: here[0] };
    if (here.length > 1) return { fail: R('ambiguous', 'section', `Na stranici ${pageName} postoji ${here.length} sekcija „${SECTION_SR[t]}” — ne znam na koju mislite. Izmenu napravite iz uređivača sekcija ili uklonite višak.`) };
    const elsewhere = pagesWith(doc, t);
    return { fail: R('ambiguous', 'section', elsewhere.length
      ? `Sekcija „${SECTION_SR[t]}” nije na stranici ${pageName}, već na: ${elsewhere.map((p) => `„${p.title}”`).join(', ')}. Izaberite tu stranicu pa ponovite naredbu.`
      : `Sekcija „${SECTION_SR[t]}” ne postoji na stranici ${pageName}. Ako je želite, napišite „dodaj sekciju ${SECTION_SR[t].toLowerCase()}”.`) };
  };

  // 0) hard refusals and unsupported global operations
  if (/((obrisi|ukloni|izbrisi|delete|remove)\s+(ceo |celi |the whole |the entire |entire |whole )?(sajt|website|site)\b|sve sekcije|all sections|\beverything\b|\bsve\b$)/.test(n))
    return R('refused', 'other', 'Brisanje celog sajta ili svih sekcija nije dozvoljeno komandom. Pojedinačne sekcije možete ukloniti jednu po jednu; stare verzije ostaju u istoriji.');
  if (/(prevedi|translate|na engleski|in english|na nemacki|in german|cirilic|cyrillic)/.test(n))
    return R('unsupported', 'content', 'Prevod sajta na drugi jezik ili pismo još nije podržan (sajt je na srpskom, latinica). Ništa nije promenjeno.');
  if (/(\bstranic\w*|\bpage\b)/.test(n) && V_ADD.test(n) && !sectionTypeIn(n.replace(/stranic\w*|page/g, '')))
    return R('unsupported', 'section', 'Dodavanje novih stranica komandom još nije podržano (planirano za sledeću fazu). Postojeće stranice: ' + doc.pages.map((p) => `„${p.title}”`).join(', ') + '.');

  // 1) features
  if (/(\bchat\b|\bcet\b|cet asistent)/.test(n) && /(ukljuc|iskljuc|ukloni|dodaj|sakrij|prikazi|enable|disable|turn on|turn off|remove|add|hide|show)/.test(n)) {
    const v = !/(iskljuc|ukloni|sakrij|disable|turn off|remove|hide)/.test(n);
    return R('ok', 'feature', `Chat ${v ? 'uključen' : 'isključen'}.`, [{ op: 'setFeature', feature: 'chat', value: v }]);
  }
  if (/(glasovn|\bglas\b|voice)/.test(n) && /(ukljuc|iskljuc|ukloni|dodaj|enable|disable|turn on|turn off|remove|add)/.test(n)) {
    const v = !/(iskljuc|ukloni|disable|turn off|remove)/.test(n);
    return R('ok', 'feature', `Glasovni asistent ${v ? 'uključen' : 'isključen'} na sajtu.`, [{ op: 'setFeature', feature: 'voice', value: v }]);
  }

  // 2) images — never silently turned into a decorative gallery
  const imageWord = /(\bslik\w*|\bfotografij\w*|\bfotk\w*|\bfoto\b|\bimage\w*|\bpicture\w*|\bphoto\w*)/.test(n);
  if (imageWord) {
    const productImage = /(proizvod\w*|artikl\w*|\bproduct\w*)/.test(n) && !/(galerij|gallery)/.test(n);
    if (productImage) {
      const prods = ctx.products ?? [];
      const named = prods.filter((p) => n.includes(normalize(p.name)));
      if (named.length === 1)
        return R('unsupported', 'image', `Slika proizvoda „${named[0].name}” se postavlja u katalogu (Proizvodi → „${named[0].name}” → slika), a ne u Website Builder-u. Sajt je potom automatski prikazuje. Ništa nije promenjeno na sajtu.`);
      return R('ambiguous', 'image', named.length > 1
        ? `Naziv odgovara za više proizvoda (${named.map((p) => `„${p.name}”`).join(', ')}) — navedite tačan naziv. Slike proizvoda se postavljaju u katalogu.`
        : 'Za koji proizvod? Slike proizvoda se postavljaju u katalogu (Proizvodi → izaberite proizvod → slika); Website Builder ne menja katalog. Ništa nije promenjeno.');
    }
    if (/(galerij|gallery)/.test(n) && V_ADD.test(n)) { /* falls through to section handling below: "dodaj galeriju slika" */ }
    else if (/(uvod|\bhero\b|naslovn|\bbanner\b|o nama|\babout\b|pozadin|background)/.test(n))
      return R('unsupported', 'image', 'Postavljanje sopstvene fotografije u uvodnu sekciju, „O nama” ili pozadinu još nije podržano — trenutno se prikazuju dekorativne ilustracije. Planirano je u sledećoj fazi (biblioteka medija). Ništa nije promenjeno.');
    else
      return R('ambiguous', 'image', 'Koju sliku i gde? Slike proizvoda se postavljaju u katalogu; dekorativnu galeriju dodajete sa „dodaj galeriju”; sopstvene fotografije u sekcijama još nisu podržane. Ništa nije promenjeno.');
  }

  // 3) colours
  const colorKey = /(\bboj\w*|nijans\w*|akcen\w*|accent|colou?r\w*|pozadin\w*|background|\bdugm\w*|button\w*)/.test(n);
  const color = colorFrom(n);
  if (colorKey && /(boj\w* (teksta|slova|fonta)|(tekst|slova)\w* boj|text colou?r|font colou?r|colou?r of (the )?text)/.test(n))
    return R('unsupported', 'design', 'Boja teksta se ne podešava ručno — određuje se automatski prema pozadini da bi tekst uvek bio čitljiv (WCAG). Možete promeniti glavnu boju, akcenat ili pozadinu.');
  if (colorKey && color) {
    const targetKey = /(akcen|accent|isticanj|highlight)/.test(n) ? 'accent' : /(pozadin|background)/.test(n) ? 'bg' : 'primary';
    const button = targetKey === 'primary' && /(dugm|button)/.test(n);
    const label = targetKey === 'primary' ? 'glavna boja (brend)' : targetKey === 'accent' ? 'akcenat' : 'pozadina';
    return R('ok', 'design', `Boja: ${label} → ${color.label}.${button ? ' Dugmad koriste glavnu boju sajta, pa se menja glavna boja (i drugi elementi u toj boji).' : ''} Kontrast se automatski proverava.${targetKey === 'primary' ? ' Boja ostaje i kada promenite stil.' : ''}`,
      [{ op: 'setTheme', patch: { colors: { [targetKey]: color.hex.toLowerCase() } } }]);
  }

  // 4) theme mode and named directions
  if (/(\btamn\w*|\bdark\w*|\bnocn\w*)/.test(n) && /(tem\w*|rezim|dizajn|pozadin|stil|izgled|mode|theme|style|look|sajt|website|\bsite\b|\bdark\w*)/.test(n) && !color) {
    if (doc.theme.direction === 'tamno') return R('noop', 'design', 'Sajt već koristi tamni stil.');
    return R('ok', 'design', 'Prebacivanje na tamni stil („Tamno i luksuzno”); glavna boja brenda se zadržava.', [{ op: 'setDirection', direction: 'tamno' }]);
  }
  if (/(\bsvetl\w*|\blight\b)/.test(n) && /(tem\w*|rezim|pozadin|mode|theme|background)/.test(n) && !color) {
    if (doc.theme.mode !== 'dark') return R('noop', 'design', 'Sajt već koristi svetlu temu.');
    return R('ok', 'design', 'Prebacivanje na svetli stil („Moderno i odlučno”); glavna boja brenda se zadržava.', [{ op: 'setDirection', direction: 'moderno' }]);
  }

  // 5) typography and spacing
  const fontWord = /(\bfont\w*|\bslova\b|\bslovima\b|tipograf\w*|typograph\w*|typeface)/.test(n);
  if (fontWord && /(serif|klasic|elegant|classic)/.test(n) && !/sans/.test(n)) return R('ok', 'design', 'Naslovi serifnim (klasičnim) fontom.', [{ op: 'setTheme', patch: { fonts: { heading: 'serif' } } }]);
  if (fontWord && /(sans|moderan|modern|jednostav|simple|clean)/.test(n)) return R('ok', 'design', 'Moderan sans-serif font za naslove i tekst.', [{ op: 'setTheme', patch: { fonts: { heading: 'sans', body: 'sans' } } }]);
  if (fontWord && /(zaobljen|rounded|okrugl)/.test(n)) return R('ok', 'design', 'Zaobljen font za naslove i tekst.', [{ op: 'setTheme', patch: { fonts: { heading: 'rounded', body: 'rounded' } } }]);
  if (/((\bvec\w*|krupn\w*|\bbigger\b|larger).*(slov|tekst|font|text)|(slov|tekst|font|text)\w* .*(\bvec\w*|krupn\w*|bigger|larger))/.test(n)) {
    if (doc.theme.scale >= 1.3) return R('noop', 'design', 'Slova su već najveća dozvoljena.');
    return R('ok', 'design', 'Veća slova.', [{ op: 'setTheme', patch: { scale: Math.min(1.3, +(doc.theme.scale + 0.1).toFixed(2)) } }]);
  }
  if (/((\bmanj\w*|sitn\w*|smaller).*(slov|tekst|font|text)|(slov|tekst|font|text)\w* .*(\bmanj\w*|smaller))/.test(n)) {
    if (doc.theme.scale <= 0.85) return R('noop', 'design', 'Slova su već najmanja dozvoljena.');
    return R('ok', 'design', 'Manja slova.', [{ op: 'setTheme', patch: { scale: Math.max(0.85, +(doc.theme.scale - 0.1).toFixed(2)) } }]);
  }
  if (/(zaobljen\w*|\bobl\w*|rounded|rounder|round corners)/.test(n)) return R('ok', 'design', 'Zaobljeniji uglovi.', [{ op: 'setTheme', patch: { radius: Math.min(28, doc.theme.radius + 8) } }]);
  if (/(\bostr\w*|uglast\w*|kockast\w*|sharp\w*|square corners)/.test(n)) return R('ok', 'design', 'Oštriji uglovi.', [{ op: 'setTheme', patch: { radius: Math.max(0, doc.theme.radius - 8) } }]);
  if (/(vise prostora|prozracn\w*|vise razmaka|more space|more whitespace|spacious|airy)/.test(n)) return R('ok', 'design', 'Više prostora između sekcija.', [{ op: 'setTheme', patch: { density: 'airy' } }]);
  if (/(zbijen\w*|kompakt\w*|manje prostora|manje razmaka|less space|compact|tighter)/.test(n)) return R('ok', 'design', 'Kompaktniji raspored.', [{ op: 'setTheme', patch: { density: 'compact' } }]);

  // 6) content (text) changes — require the new text in quotes
  const sectionsMentioned = sectionTypesIn(n.replace(/\bnaslov(a|u|om|e)?\b|\bpodnaslov\w*|\bheading\b|\btitle\b|\bsubtitle\b|\bsubheading\b/g, ' '));
  const contentField =
    /(podnaslov|opis ispod|subtitle|subheading|tagline)/.test(n) ? 'subheading'
      : /(\bseo\b|\bmeta\b|naslov stranic|page title|u pretrazi|za pretragu|za google|\bgoogle\b|opis stranice|opis sajta|\bsearch\b)/.test(n) ? 'meta'
      : /(\bnaslov\w*|\bheading\b|\btitle\b|\bheadline\b)/.test(n) ? 'heading'
      : /(dugm\w*|button|cta (text|label)|tekst poziva)/.test(n) ? 'ctaLabel'
      : /(\btekst\w*|\bopis\w*|\btext\b|\bcopy\b|\bbody\b|\bdescription\b|\bparagraf\w*|\bparagraph\b)/.test(n) && sectionsMentioned.length ? 'body'
      : undefined;
  if (contentField && (V_CHANGE.test(n) || q !== undefined) && !V_REMOVE.test(n) && !V_MOVE.test(n)) {
    if (q === undefined) return R('ambiguous', 'content', 'Koji novi tekst? Napišite ga pod navodnicima, npr. promeni naslov u "Dobrodošli".');
    if (!q.trim()) return R('ambiguous', 'content', 'Novi tekst je prazan — napišite ga pod navodnicima.');
    if (contentField === 'meta') {
      const f = /(opis|description)/.test(n) ? 'description' : 'title';
      const max = f === 'title' ? 70 : 170;
      if (q.length > max) return R('refused', 'content', `SEO ${f === 'title' ? 'naslov' : 'opis'} može imati najviše ${max} karaktera (uneto ${q.length}).`);
      return R('ok', 'content', `SEO ${f === 'title' ? 'naslov' : 'opis'} → „${q}”.`, [{ op: 'setMeta', field: f, value: q }]);
    }
    if (sectionsMentioned.length > 1) return R('ambiguous', 'content', `Pominjete više sekcija (${sectionsMentioned.map((t) => `„${SECTION_SR[t]}”`).join(', ')}) — za koju menjam tekst?`);
    const t: SectionType = sectionsMentioned[0] ?? (contentField === 'body' ? 'about' : contentField === 'ctaLabel' ? 'hero' : 'hero');
    if (contentField === 'body' && !['about', 'hero', 'contact', 'inquiry'].includes(t)) return R('unsupported', 'content', `Sekcija „${SECTION_SR[t]}” nema slobodan tekst koji se menja komandom — njen sadržaj dolazi iz potvrđenih podataka (Business Brain / katalog). Promenite naslov ili podatke u izvoru.`);
    if (contentField === 'ctaLabel' && !['hero', 'cta'].includes(t)) return R('unsupported', 'content', `Sekcija „${SECTION_SR[t]}” nema dugme čiji se tekst menja.`);
    const r = target(t);
    if ('fail' in r) return r.fail;
    const prop = contentField === 'body' ? (t === 'about' ? 'body' : 'subheading') : contentField;
    const max = prop === 'heading' ? 120 : prop === 'ctaLabel' ? 40 : prop === 'subheading' ? 300 : 3000;
    if (q.length > max) return R('refused', 'content', `Tekst je predugačak za to polje (najviše ${max} karaktera, uneto ${q.length}).`);
    const what = prop === 'heading' ? 'Naslov' : prop === 'subheading' ? 'Podnaslov' : prop === 'ctaLabel' ? 'Tekst dugmeta' : 'Tekst';
    return R('ok', 'content', `${what} sekcije „${SECTION_SR[t]}” → „${q}”.`, [{ op: 'setSectionProp', sectionId: r.section.id, prop, value: q }]);
  }

  // 7) unsupported section types (checked before generic add/remove so they are never substituted)
  const unsup = UNSUPPORTED_SECTIONS.find(([re]) => re.test(n));
  if (unsup && (V_ADD.test(n) || /sekcij|section|deo |dodaj/.test(n)))
    return R('unsupported', 'section', `Sekcija „${unsup[1]}” još ne postoji u Website Builder-u (planirano za sledeću fazu). Ništa nije promenjeno${unsup[1].startsWith('recenzije') ? ' — utisci kupaca se ne izmišljaju, moraće da dolaze iz stvarnih, potvrđenih izvora' : ''}.`);

  // 8) layout / variant changes
  const t0 = sectionTypeIn(n);
  const wantsFullWidthHero = /(cel[aeiou] sirin\w*|full[- ]width|preko cele)/.test(n) && (t0 === 'hero' || /(uvod|hero|naslovn|banner)/.test(n));
  if (wantsFullWidthHero) {
    const r = target('hero'); if ('fail' in r) return r.fail;
    if (r.section.variant === 'banner') return R('noop', 'section', 'Uvodna sekcija je već preko cele širine.');
    return R('ok', 'section', 'Uvodna sekcija preko cele širine (raspored „banner”).', [{ op: 'setVariant', sectionId: r.section.id, variant: 'banner' }]);
  }
  const LAYOUT_NAMES: [RegExp, string[]][] = [[/(\blist\w*|\blistu\b|\blista\b|spisak)/, ['list']], [/(mrez\w*|\bgrid\b|kartic\w*|\bcards?\b)/, ['grid', 'cards']], [/(tabel\w*|\btable\b)/, ['table']], [/(istaknut\w*|featured)/, ['featured']], [/(mozaik|mosaic)/, ['mosaic']], [/(\bniz\b|\bstrip\b|\btraka\b)/, ['strip']], [/(harmonik|accordion)/, ['accordion']], [/(centrir\w*|centered|na sredini)/, ['centered']]];
  const layoutName = LAYOUT_NAMES.find(([re]) => re.test(n));
  if (t0 && layoutName && /(\bkao\b|\bas\b|\bu obliku\b|\bin a\b|\bin\b|raspored|prikaz|prikazi|layout|view|display|show|variant)/.test(n) && !V_ADD.test(n) && !V_REMOVE.test(n)) {
    const r = target(t0); if ('fail' in r) return r.fail;
    const variant = layoutName[1].find((v) => VARIANTS[t0].includes(v));
    if (!variant) return R('unsupported', 'section', `Sekcija „${SECTION_SR[t0]}” nema raspored „${layoutName[1][0]}”. Dostupno: ${VARIANTS[t0].join(', ')}.`);
    if (r.section.variant === variant) return R('noop', 'section', `Sekcija „${SECTION_SR[t0]}” već koristi raspored „${variant}”.`);
    return R('ok', 'section', `Raspored sekcije „${SECTION_SR[t0]}” → ${variant}.`, [{ op: 'setVariant', sectionId: r.section.id, variant }]);
  }

  // 9) move (relative and absolute)
  if (V_MOVE.test(n) && t0) {
    const types = sectionTypesIn(n);
    const rel = /(\biznad\b|\bpre\b|\babove\b|\bbefore\b)/.test(n) ? 'before' : /(\bispod\b|\bposle\b|\bbelow\b|\bafter\b)/.test(n) ? 'after' : undefined;
    if (rel) {
      if (types.length !== 2) return R('ambiguous', 'section', 'Navedite tačno dve sekcije, npr. „stavi galeriju iznad usluga”.');
      // the moved section is the one mentioned first in the sentence
      const idx = (t: SectionType) => n.search(SECTION_WORDS.find(([, x]) => x === t)![0]);
      const [mover, anchor] = [...types].sort((a, b) => idx(a) - idx(b));
      const a = target(mover); if ('fail' in a) return a.fail;
      const b = target(anchor); if ('fail' in b) return b.fail;
      const from = page.sections.indexOf(a.section); let to = page.sections.indexOf(b.section);
      if (from < to) to -= 1; // index after removing the mover
      if (rel === 'after') to += 1;
      if (to === 0 && page.sections[0]?.type === 'hero' && mover !== 'hero') return R('refused', 'section', 'Uvodna sekcija mora ostati prva na stranici.');
      if (to === from) return R('noop', 'section', `Sekcija „${SECTION_SR[mover]}” je već ${rel === 'before' ? 'iznad' : 'ispod'} sekcije „${SECTION_SR[anchor]}”.`);
      return R('ok', 'section', `Sekcija „${SECTION_SR[mover]}” premeštena ${rel === 'before' ? 'iznad' : 'ispod'} sekcije „${SECTION_SR[anchor]}”.`, [{ op: 'moveSection', sectionId: a.section.id, delta: to - from }]);
    }
    if (types.length > 1) return R('ambiguous', 'section', `Pominjete više sekcija (${types.map((t) => `„${SECTION_SR[t]}”`).join(', ')}) — koju pomeram i gde?`);
    const r = target(t0); if ('fail' in r) return r.fail;
    const top = /(na pocetak|na vrh|\bprv\w*|to the top|\bfirst\b|\btop\b)/.test(n), bottom = /(na kraj|na dno|posled\w*|to the bottom|\blast\b|\bbottom\b)/.test(n);
    const up = /(\bgore\b|\bvise\b|ranije|\bup\b|higher|earlier)/.test(n), down = /(\bdole\b|\bnize\b|kasnije|\bdown\b|lower|later)/.test(n);
    if (!top && !bottom && !up && !down) return R('ambiguous', 'section', `Gde da pomerim sekciju „${SECTION_SR[t0]}”? Npr. „gore”, „dole”, „na početak”, „na kraj” ili „iznad usluga”.`);
    if (t0 === 'hero' && page.sections[0]?.id === r.section.id) return R('refused', 'section', 'Uvodna sekcija mora ostati prva na stranici.');
    const delta = top ? -20 : bottom ? 20 : up ? -1 : 1;
    return R('ok', 'section', `Sekcija „${SECTION_SR[t0]}” pomerena ${top ? 'na početak (posle uvodne sekcije)' : bottom ? 'na kraj' : delta < 0 ? 'jedno mesto naviše' : 'jedno mesto naniže'}.`, [{ op: 'moveSection', sectionId: r.section.id, delta }]);
  }

  // 10) remove
  if (V_REMOVE.test(n) && t0) {
    const types = sectionTypesIn(n);
    if (types.length > 1) return R('ambiguous', 'section', `Pominjete više sekcija (${types.map((t) => `„${SECTION_SR[t]}”`).join(', ')}) — uklanjajte jednu po jednu.`);
    const here = sectionsOfType(page, t0);
    if (!here.length) { const el = pagesWith(doc, t0); return R('noop', 'section', `Sekcija „${SECTION_SR[t0]}” ne postoji na stranici ${pageName}${el.length ? ` (nalazi se na: ${el.map((p) => `„${p.title}”`).join(', ')} — izaberite tu stranicu da biste je uklonili)` : ''}. Ništa nije promenjeno.`); }
    if (here.length > 1) return R('ambiguous', 'section', `Na stranici ${pageName} postoji ${here.length} sekcija „${SECTION_SR[t0]}” — ne znam koju da uklonim.`);
    if (t0 === 'hero' && page.id === 'home' && page.sections[0]?.id === here[0].id) return R('refused', 'section', 'Uvodna sekcija početne stranice ne može se ukloniti.');
    return R('ok', 'section', `Uklonjena sekcija „${SECTION_SR[t0]}” sa stranice ${pageName}.`, [{ op: 'removeSection', sectionId: here[0].id }]);
  }

  // 11) add
  if (V_ADD.test(n) && t0) {
    const types = sectionTypesIn(n);
    if (types.length > 1 && !(types.includes('gallery') && /(galerij\w* proizvod|product gallery|gallery of products)/.test(n)))
      return R('ambiguous', 'section', `Pominjete više sekcija (${types.map((t) => `„${SECTION_SR[t]}”`).join(', ')}) — dodajte jednu po jednu.`);
    let t = t0;
    if (/(galerij\w* proizvod|product gallery|gallery of products)/.test(n)) {
      // a "product gallery" is the products section in a grid, not decorative art
      if (doc.siteType === 'service') return R('unsupported', 'section', 'Ovaj sajt je za usluge i nema katalog proizvoda — galerija proizvoda nije dostupna. Za dekorativnu galeriju napišite „dodaj galeriju”.');
      t = 'products';
      const ex = sectionsOfType(page, 'products');
      if (ex.length === 1) return ex[0].variant === 'grid' ? R('noop', 'section', 'Proizvodi se već prikazuju kao mreža (galerija).') : R('ok', 'section', 'Proizvodi se prikazuju kao mreža (galerija proizvoda).', [{ op: 'setVariant', sectionId: ex[0].id, variant: 'grid' }]);
    }
    if (t === 'products' && doc.siteType === 'service') return R('unsupported', 'section', 'Ovaj sajt je za usluge i nema katalog proizvoda.');
    if (sectionsOfType(page, t).length && t !== 'cta') return R('noop', 'section', `Sekcija „${SECTION_SR[t]}” već postoji na stranici ${pageName} — nije dodata ponovo.`);
    if (page.sections.length >= 20) return R('refused', 'section', 'Stranica već ima najveći dozvoljeni broj sekcija (20).');
    return R('ok', 'section', `Dodata sekcija „${SECTION_SR[t]}” na stranicu ${pageName}${t === 'gallery' ? ' (dekorativne ilustracije; sopstvene fotografije još nisu podržane)' : ''}.`, [{ op: 'addSection', pageId: page.id, type: t }]);
  }

  // 12) cycle a section's variant ("promeni raspored usluga")
  if (/(raspored|varijant|prikaz|layout|variant)/.test(n) && t0) {
    const r = target(t0); if ('fail' in r) return r.fail;
    const vs = VARIANTS[t0];
    if (vs.length < 2) return R('noop', 'section', `Sekcija „${SECTION_SR[t0]}” ima samo jedan raspored.`);
    const next = vs[(vs.indexOf(r.section.variant) + 1) % vs.length];
    return R('ok', 'section', `Novi raspored sekcije „${SECTION_SR[t0]}”: ${next}.`, [{ op: 'setVariant', sectionId: r.section.id, variant: next }]);
  }

  // 13) style directions (named or by adjective), incl. "luxurious"
  if (LUXURY.test(n)) {
    if (doc.theme.direction === 'tamno') return R('noop', 'design', 'Sajt već koristi „Tamno i luksuzno”.');
    if (doc.theme.direction === 'elegantno') return R('ambiguous', 'design', 'Sajt već koristi pravac „Elegantno”. Luksuzniji dostupan pravac je „Tamno i luksuzno” (tamna pozadina) — napišite „tamna tema” ako to želite. Builder ima 8 unapred definisanih pravaca; slobodniji opis stila još nije podržan.');
    return R('ok', 'design', 'Najbliži dostupan pravac za „luksuzno”: Elegantno (serifni naslovi, prigušeni tonovi). Za tamnu varijantu napišite „tamna tema”. Glavna boja brenda se zadržava.', [{ op: 'setDirection', direction: 'elegantno' }]);
  }
  const namedAll = DIRECTIONS.filter((d) => new RegExp(`\\b${normalize(d.key)}\\b`).test(n) || new RegExp(`\\b${normalize(d.sr.split(' ')[0])}\\b`).test(n));
  const adj = DIR_WORDS.filter((d) => d.re.test(n));
  if (namedAll.length || (adj.length && (STYLE_WORD.test(n) || /(ij[ei]\w*\b|\bmore\b|\bvise\b|\bmalo\b)/.test(n) || V_CHANGE.test(n) || /\b(napravi|ucini)\b/.test(n)))) {
    const keys = namedAll.length ? namedAll.map((d) => d.key) : [...new Set(adj.map((a) => a.key))];
    if (keys.length > 1) return R('ambiguous', 'design', `Opis odgovara za više stilova (${keys.map((k) => dirByKey(k).sr).join(', ')}) — izaberite jedan.`);
    const d = dirByKey(keys[0]);
    if (doc.theme.direction === d.key) return R('noop', 'design', `Sajt već koristi pravac „${d.sr}”.`);
    return R('ok', 'design', `Dizajnerski pravac → ${d.sr}. Glavna boja brenda se zadržava.`, [{ op: 'setDirection', direction: d.key }]);
  }

  // 14) partially understood: give a targeted hint instead of guessing
  if (colorKey && !color) return R('ambiguous', 'design', 'Koju boju? Npr. „promeni boju u tamnoplavu”, „akcenat u zlatnu”, „pozadinu u krem” ili heks kod „#1d3d6e”.');
  if (t0 && (V_ADD.test(n) || V_CHANGE.test(n) || V_REMOVE.test(n))) return R('ambiguous', 'section', `Razumem da se odnosi na sekciju „${SECTION_SR[t0]}”, ali ne i šta tačno treba uraditi. Npr. „promeni naslov ${SECTION_SR[t0].toLowerCase()} u \"…\"”, „ukloni …”, „pomeri … gore”.`);
  if (STYLE_WORD.test(n)) return R('ambiguous', 'design', `Koji stil? Dostupni pravci: ${DIRECTIONS.map((d) => d.sr).join(', ')}.`);
  return R('unrecognized', 'other', 'Nije prepoznato.');
}

// ── application ──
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
  const d: SiteDoc = structuredClone(doc);
  const locate = (id: string) => { for (const p of d.pages) { const i = p.sections.findIndex((s) => s.id === id); if (i >= 0) return { p, i }; } throw new Error(`Sekcija ${id} ne postoji.`); };
  for (const o of ops) {
    switch (o.op) {
      case 'setMeta': d.meta[o.field] = o.value; break;
      case 'setTheme': {
        const patch = o.patch as { colors?: Record<string, string> };
        d.theme = normalizeTheme(deepMerge(d.theme, o.patch));
        // An explicitly chosen main/accent colour is remembered so a later style change keeps it.
        if (typeof patch.colors?.primary === 'string') d.theme.brandColor = patch.colors.primary.toLowerCase();
        if (typeof patch.colors?.accent === 'string') d.theme.accentColor = patch.colors.accent.toLowerCase();
        break;
      }
      case 'setDirection': {
        const dir = DIRECTIONS.find((x) => x.key === o.direction); if (!dir) throw new Error('Nepoznat pravac.');
        const scale = d.theme.scale; // text size is a reading preference, not part of a style
        d.theme = { ...buildTheme(dir, inferBrandColor(d.theme), d.theme.accentColor), scale };
        break;
      }
      case 'setSectionProp': { const { p, i } = locate(o.sectionId); (p.sections[i].props as any)[o.prop] = o.value; break; }
      case 'setVariant': { const { p, i } = locate(o.sectionId); if (!VARIANTS[p.sections[i].type].includes(o.variant)) throw new Error('Nepoznata varijanta.'); p.sections[i].variant = o.variant; break; }
      case 'addSection': { const p = d.pages.find((x) => x.id === o.pageId); if (!p) throw new Error('Stranica ne postoji.'); let s = blankSection(o.type, d); if (fill) s = fill(s); const at = o.index ?? Math.max(1, p.sections.length - (p.sections.at(-1)?.type === 'contact' ? 1 : 0)); p.sections.splice(at, 0, s); break; }
      case 'removeSection': { const { p, i } = locate(o.sectionId); if (p.sections[i].type === 'hero' && i === 0 && p.id === 'home') throw new Error('Uvodna sekcija početne stranice ne može se ukloniti.'); p.sections.splice(i, 1); break; }
      case 'moveSection': { const { p, i } = locate(o.sectionId); const to = Math.max(p.sections[0]?.type === 'hero' && p.sections[i].type !== 'hero' ? 1 : 0, Math.min(p.sections.length - 1, i + o.delta)); const [s] = p.sections.splice(i, 1); p.sections.splice(to, 0, s); break; }
      case 'setFeature': d.features[o.feature] = o.value; break;
    }
  }
  const r = siteDocSchema.safeParse(d);
  if (!r.success) throw new Error(`Izmena bi napravila neispravan sajt: ${r.error.issues[0]?.path.join('.')} ${r.error.issues[0]?.message}`);
  return r.data;
}
export const patchOpSchemaTypes = SECTION_TYPES;
