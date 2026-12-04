/**
 * Website Builder adapter for the static demo.
 * Reuses the backend's own site generator, renderer, design rules and natural-language editor
 * (apps/server/src/modules/sites) — running here in the browser instead of on a server.
 *
 * Demo differences (documented in docs/DEMO_GITHUB_PAGES.md):
 *  - no cart, checkout, payments, chat or voice widgets; no "terms of purchase" page;
 *  - links inside the preview never leave the page (they switch the previewed page);
 *  - profile fields are linked through tokens ({{naziv}}, {{slogan}}, {{opis}}, {{grad}}), so a profile edit shows up on the site;
 *  - services, products, hours, contact, FAQ, rules and "why us" are read live from the demo data at render time.
 */
import { generateProposals } from '@server/modules/sites/generator';
import { renderPage, type RenderProduct } from '@server/modules/sites/render';
import { parseInstruction, applyOps, notAppliedMessage, type PatchOp, type ParseContext } from '@server/modules/sites/editor';
import { DIRECTIONS, buildTheme, normalizeTheme, contrast, inferBrandColor } from '@server/modules/sites/design';
import { siteDocSchema, type SiteDoc, type Section } from '@server/modules/sites/schema';
import type { BrainSnapshot } from '@server/modules/brain/snapshot';
import type { BizData, SiteType } from './types';
import { uid } from './util';
import { FRAME_SCRIPT } from './frame-script';

export type { SiteDoc, Section };
export { DIRECTIONS, siteDocSchema };

export const TOKENS = { name: '{{naziv}}', tagline: '{{slogan}}', description: '{{opis}}', city: '{{grad}}' } as const;
const MODES: Record<SiteType, string> = { service: 'service', physical_store: 'physical_retail', digital_store: 'digital_products' };

/** The Business Brain as the site generator sees it: profile + catalog + owner facts (only what the owner entered). */
export function snapshot(b: BizData): BrainSnapshot {
  const p = b.profile;
  const openDays = p.hours.filter((h) => !h.closed);
  return {
    name: p.name, industry: p.industry, modes: [MODES[p.siteType]], region: null,
    tagline: p.tagline.trim() || undefined, description: p.description.trim() || undefined,
    services: b.services.filter((s) => s.active).map((s) => ({ factId: s.id, name: s.name, description: s.description || undefined, price_minor: s.priceMinor ?? undefined, currency: 'RSD', duration_min: s.durationMin ?? undefined })),
    hours: openDays.length ? p.hours.map((h) => ({ day: h.day, factId: h.id, open: h.open, close: h.close, closed: h.closed })) : [],
    address: p.address.trim() ? { text: p.address.trim(), city: p.city.trim() || undefined } : undefined,
    phone: p.phone.trim() || undefined, email: p.email.trim() || undefined,
    policies: b.facts.filter((f) => f.category === 'policy').map((f) => ({ factId: f.id, key: f.title, title: f.title, text: f.text })),
    faq: b.facts.filter((f) => f.category === 'faq').map((f) => ({ factId: f.id, q: f.title, a: f.text })),
    brand: { primaryColor: /^#[0-9a-f]{6}$/i.test(p.brandColor) ? p.brandColor.toLowerCase() : undefined, tone: b.facts.find((f) => f.category === 'brand')?.text },
    audience: b.facts.find((f) => f.category === 'audience')?.text,
    facts: [],
  };
}

const PAYMENT_TEXT = /plaćanj|placanj|kartic|pouzeć|narudžbin|link za preuzimanje/i;
const POLICY_PREFIX = 'pravila-';

/** Remove commerce/payment parts and link profile fields through tokens. Result is a valid SiteDoc. */
export function demoize(doc: SiteDoc, b: BizData): SiteDoc {
  const d: SiteDoc = structuredClone(doc);
  const p = b.profile;
  d.features = { cart: false, chat: false, voice: false };
  d.pages = d.pages.filter((pg) => pg.id !== 'terms');
  const tok = (s: string | undefined, val: string, token: string) => (s && val.trim() && s.includes(val.trim()) ? s.split(val.trim()).join(token) : s);
  d.meta.businessName = TOKENS.name;
  d.meta.title = tok(d.meta.title, p.name, TOKENS.name) ?? d.meta.title;
  d.meta.description = tok(tok(d.meta.description, p.description, TOKENS.description), p.name, TOKENS.name) ?? d.meta.description;
  for (const pg of d.pages) {
    pg.sections = pg.sections.filter((s) => s.type !== 'policies');
    for (const s of pg.sections) {
      const pr = s.props;
      if (s.type === 'hero') {
        if (p.tagline.trim() && pr.heading?.startsWith(p.tagline.trim())) pr.heading = TOKENS.tagline;
        if (p.description.trim() && pr.subheading === p.description.trim()) pr.subheading = TOKENS.description;
      }
      if (s.type === 'about' && p.description.trim() && pr.body === p.description.trim()) pr.body = TOKENS.description;
      if (s.type === 'values' && pr.items) pr.items = pr.items.filter((i) => !PAYMENT_TEXT.test(`${i.title} ${i.text ?? ''}`));
    }
    // Every design shows the Business Brain FAQ: if the chosen layout has no FAQ section, one is added to the contact page
    // (it is hidden at render time while the Brain has no questions).
    if (pg.id === 'contact' && !d.pages.some((x) => x.sections.some((s) => s.type === 'faq' && !s.id.startsWith(POLICY_PREFIX)))) {
      pg.sections.push({ id: `faq-${uid().slice(0, 8)}`, type: 'faq', variant: 'accordion', props: { heading: 'Česta pitanja' } });
    }
    if (pg.id === 'contact' && !pg.sections.some((s) => s.id.startsWith(POLICY_PREFIX))) {
      pg.sections.push({ id: `${POLICY_PREFIX}${uid().slice(0, 8)}`, type: 'faq', variant: 'list', props: { heading: 'Pravila i uslovi' } });
    }
  }
  return siteDocSchema.parse(d);
}

/** Three design proposals (backend generator), already adapted for the demo. First one is recommended. */
export function proposals(b: BizData) {
  return generateProposals(snapshot(b), b.profile.siteType).map((x) => ({ key: x.direction.key, name: x.direction.sr, description: x.direction.description, recommended: x.recommended, rationale: x.rationale, doc: demoize(x.document, b) }));
}

/** Fill tokens and live data into a copy of the document, just before rendering. Never stored. */
export function withLiveData(doc: SiteDoc, b: BizData): SiteDoc {
  const p = b.profile;
  const fill = (s: string) => s.split(TOKENS.name).join(p.name).split(TOKENS.tagline).join(p.tagline || p.name).split(TOKENS.description).join(p.description).split(TOKENS.city).join(p.city);
  const d: SiteDoc = JSON.parse(JSON.stringify(doc, (_k, v) => (typeof v === 'string' ? fill(v) : v)));
  const services = b.services.filter((s) => s.active);
  const faq = b.facts.filter((f) => f.category === 'faq');
  const rules = b.facts.filter((f) => f.category === 'policy');
  const story = b.facts.filter((f) => f.category === 'story');
  d.features = { cart: false, chat: false, voice: false };
  for (const pg of d.pages) {
    pg.sections = pg.sections.filter((s) => !(s.id.startsWith(POLICY_PREFIX) && !rules.length) && !(s.type === 'faq' && !s.id.startsWith(POLICY_PREFIX) && !faq.length && !(s.props.items ?? []).length));
    for (const s of pg.sections) {
      if (s.type === 'services') s.props.items = services.map((x) => ({ title: x.name, text: x.description || (x.durationMin ? `Trajanje: ${x.durationMin} min` : undefined), priceMinor: x.priceMinor ?? undefined, currency: 'RSD' }));
      if (s.type === 'faq' && s.id.startsWith(POLICY_PREFIX)) s.props.items = rules.map((f) => ({ title: f.title, text: f.text }));
      else if (s.type === 'faq' && faq.length) s.props.items = faq.map((f) => ({ title: f.title, text: f.text }));
      if (s.type === 'values' && story.length) s.props.items = story.slice(0, 6).map((f) => ({ title: f.title, text: f.text }));
    }
  }
  return d;
}

export function liveProducts(b: BizData): RenderProduct[] {
  return b.products.filter((x) => x.active).map((x) => ({
    id: x.id, name: x.name, slug: x.id, kind: x.kind, price_minor: x.priceMinor, currency: 'RSD', image_media_id: null, category_id: null,
    available: x.kind === 'physical' ? x.stock : null,
    description: x.kind === 'physical' && x.stock !== null && x.stock <= 0 ? `Trenutno nema na stanju. ${x.description}` : x.description,
  }));
}

export { FRAME_SCRIPT };

/** Full HTML of one page of the site, for an iframe srcdoc. */
export function renderHtml(doc: SiteDoc, b: BizData, pageSlug: string, opts: { label?: string; proposal?: boolean } = {}): string {
  const live = withLiveData(doc, b);
  const slug = live.pages.some((p) => p.slug === pageSlug) ? pageSlug : live.pages[0].slug;
  const html = renderPage(live, slug, {
    mode: opts.proposal ? 'proposal' : 'preview', base: 'mm-page:', brain: snapshot(b), products: liveProducts(b),
    chatEnabled: false, voiceEnabled: false, versionLabel: opts.label,
  }) ?? '';
  return html.replace(/<script src="\/_mm\/site\.js" defer><\/script>/g, '').replace('</body>', `<script>${FRAME_SCRIPT}</script></body>`);
}

export interface Issue { severity: 'error' | 'warning'; message: string }
/** Quality checks that do not need a database (same thresholds as the backend: WCAG AA contrast, SEO lengths, content). */
export function quality(doc: SiteDoc, b: BizData): { score: number; issues: Issue[] } {
  const issues: Issue[] = []; const add = (severity: Issue['severity'], message: string) => issues.push({ severity, message });
  const live = withLiveData(doc, b); const c = live.theme.colors;
  if (contrast(c.text, c.bg) < 4.5) add('error', 'Kontrast teksta i pozadine je ispod WCAG AA (4.5:1).');
  if (contrast(c.muted, c.bg) < 4.5) add('error', 'Kontrast sporednog teksta je ispod 4.5:1.');
  if (contrast(c.primaryText, c.primary) < 4.5) add('error', 'Tekst na dugmadima nije dovoljno čitljiv (4.5:1).');
  if (live.meta.title.length < 10 || live.meta.title.length > 65) add('warning', 'SEO naslov bi trebalo da ima 10–65 karaktera.');
  if (live.meta.description.length < 50 || live.meta.description.length > 165) add('warning', 'SEO opis bi trebalo da ima 50–165 karaktera.');
  for (const pg of live.pages) {
    if (!pg.sections.length) add('error', `Stranica „${pg.title}" je prazna.`);
    for (const s of pg.sections) if (s.type === 'about' && !s.props.body?.trim()) add('error', 'Sekcija „O nama" nema tekst (popunite opis u profilu ili tekst u builderu).');
  }
  const p = b.profile;
  if (!p.phone.trim() && !p.email.trim() && !p.address.trim()) add('warning', 'Nema kontakt podataka — kupci neće znati kako da vas kontaktiraju.');
  if (p.siteType !== 'service' && !b.products.some((x) => x.active)) add('error', 'Prodavnica nema nijedan aktivan proizvod.');
  if (p.siteType === 'service' && !b.services.some((x) => x.active)) add('warning', 'Nema nijedne aktivne usluge za prikaz.');
  const score = Math.max(0, 100 - issues.filter((i) => i.severity === 'error').length * 25 - issues.filter((i) => i.severity === 'warning').length * 5);
  return { score, issues };
}

/** Deterministic Serbian command → changes (backend rule parser). Chat/voice/cart are not available in this phase. */
export function command(doc: SiteDoc, text: string, pageId: string, ctx: ParseContext = {}) {
  const r = parseInstruction(doc, text, pageId, ctx);
  const blocked = r.ops.filter((o) => o.op === 'setFeature');
  const clarifications = [...r.clarifications];
  if (blocked.length) clarifications.push('Chat i glasovni asistent na sajtu nisu deo ove faze demo verzije — ta izmena nije primenjena.');
  // Same rule as the server: apply only fully understood instructions; never a part of a half-understood one.
  const safe = r.safe && !blocked.length;
  const ops = safe ? r.ops : [];
  const explanation = r.explanation.filter((x) => !/^(Chat|Glasovni)/.test(x));
  return { ops, explanation, unrecognized: r.unrecognized, clarifications, safe, outcomes: r.outcomes,
    message: safe ? '' : notAppliedMessage({ ...r, clarifications, safe: false }), doc: ops.length ? apply(doc, ops) : doc };
}
export function apply(doc: SiteDoc, ops: PatchOp[]): SiteDoc { return applyOps(doc, ops); }

/** Change the style direction. The site's own brand colour (chosen in the builder) wins; the profile colour is the fallback. */
export function setDirection(doc: SiteDoc, key: string, profileBrandColor?: string): SiteDoc {
  const dir = DIRECTIONS.find((d) => d.key === key); if (!dir) throw new Error('Nepoznat dizajnerski pravac.');
  const brand = inferBrandColor(doc.theme) ?? (profileBrandColor && /^#[0-9a-f]{6}$/i.test(profileBrandColor) ? profileBrandColor : undefined);
  return siteDocSchema.parse({ ...doc, theme: { ...buildTheme(dir, brand, doc.theme.accentColor), scale: doc.theme.scale } });
}
export function setColors(doc: SiteDoc, colors: Partial<SiteDoc['theme']['colors']>, extra: Partial<Pick<SiteDoc['theme'], 'radius' | 'density' | 'fonts' | 'scale'>> = {}): SiteDoc {
  const theme = normalizeTheme({ ...doc.theme, ...extra, colors: { ...doc.theme.colors, ...colors } });
  // explicitly chosen colours are remembered so a later style change keeps them
  if (colors.primary) theme.brandColor = colors.primary.toLowerCase();
  if (colors.accent) theme.accentColor = colors.accent.toLowerCase();
  return siteDocSchema.parse({ ...doc, theme });
}
export const sameDoc = (a: SiteDoc | null | undefined, b: SiteDoc | null | undefined) => JSON.stringify(a) === JSON.stringify(b);
