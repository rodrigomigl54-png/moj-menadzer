import { beforeEach, describe, expect, it } from 'vitest';

// Minimal in-memory localStorage (Node has none); installed before the store module loads.
const mem = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) };

const store = await import('./store');
const { seedState, newBusiness } = await import('./seed');
const site = await import('./site');
const recs = await import('./recs');
const { suggestReply } = await import('./pages/Inbox');
const { parsePrice, money } = await import('./util');
import type { BizData } from './types';
import { buildTheme, DIRECTIONS } from '@server/modules/sites/design';

const salon = () => store.getState().businesses.find((b) => b.profile.name === 'Salon Lavanda')!;
const basta = () => store.getState().businesses.find((b) => b.profile.name === 'Bašta i Dom')!;
beforeEach(() => { store.resetDemo(); });

describe('seed (synthetic data)', () => {
  it('has three businesses and no real-looking contact domains', () => {
    const s = seedState();
    expect(s.businesses.map((b) => b.profile.name)).toEqual(['Salon Lavanda', 'Bašta i Dom', 'Učionica Plus']);
    for (const b of s.businesses) if (b.profile.email) expect(b.profile.email).toMatch(/\.example$/);
  });
  it('salon starts with a site: two versions, draft equals v2', () => {
    const b = salon();
    expect(b.site.versions.map((v) => v.n)).toEqual([1, 2]);
    expect(site.sameDoc(b.site.draft, b.site.versions[1].doc)).toBe(true);
  });
});

describe('store: persistence, linked updates, reset', () => {
  it('persists every change to localStorage under mm-demo-v1', () => {
    store.updateBiz((b) => { b.profile.tagline = 'Novi slogan'; }, 'test');
    const saved = JSON.parse(mem.get(store.STORAGE_KEY)!);
    expect(saved.businesses.find((b: BizData) => b.id === saved.activeId).profile.tagline).toBe('Novi slogan');
  });
  it('logs actions and caps the log', () => {
    for (let i = 0; i < 230; i++) store.updateBiz(() => {}, `korak ${i}`);
    expect(salon().log.length).toBeLessThanOrEqual(200);
    expect(salon().log[0].text).toBe('korak 229');
  });
  it('creates, switches and deletes businesses; refuses to delete the last one', () => {
    const { id } = store.createBusiness({ name: 'Test Pekara', siteType: 'physical_store', industry: 'food' });
    expect(store.getState().activeId).toBe(id);
    store.deleteBusiness(id);
    expect(store.getState().businesses.some((b) => b.id === id)).toBe(false);
    for (const b of [...store.getState().businesses].slice(1)) store.deleteBusiness(b.id);
    expect(() => store.deleteBusiness(store.getState().businesses[0].id)).toThrow();
  });
  it('reset restores the initial synthetic data', () => {
    store.updateBiz((b) => { b.profile.name = 'Izmenjeno'; b.services = []; });
    store.resetDemo();
    expect(salon().services.length).toBe(6);
  });
});

describe('site adapter (reuses backend generator/renderer)', () => {
  it('generates several valid proposals without cart, payments or terms page', () => {
    const ps = site.proposals(basta());
    expect(ps.length).toBeGreaterThanOrEqual(2);
    for (const p of ps) {
      expect(() => site.siteDocSchema.parse(p.doc)).not.toThrow();
      expect(Object.values(p.doc.features ?? {}).every((v) => v === false)).toBe(true);
      const html = site.renderHtml(p.doc, basta(), p.doc.pages[0].slug);
      expect(html).not.toMatch(/korp[ae]|checkout|plaćanje karticom/i);
      expect(html).not.toMatch(/<script[^>]+src=/i);
    }
  });
  it('profile edits reach the site through tokens (linked modules)', () => {
    const b = structuredClone(salon());
    b.profile.name = 'Salon Lavanda Test'; b.profile.tagline = 'Sasvim novi slogan';
    const html = site.renderHtml(b.site.draft!, b, b.site.draft!.pages[0].slug);
    expect(html).toContain('Salon Lavanda Test');
    expect(html).toContain('Sasvim novi slogan');
  });
  it('catalog and Business Brain edits appear on the rendered site', () => {
    const b = structuredClone(salon());
    b.services[0].name = 'Šišanje deluxe';
    b.facts.push({ id: 'f1', category: 'faq', title: 'Imate li parking?', text: 'Da, ispred salona.', createdAt: '', updatedAt: '' });
    const all = b.site.draft!.pages.map((p) => site.renderHtml(b.site.draft!, b, p.slug)).join('\n');
    expect(all).toContain('Šišanje deluxe');
    expect(all).toContain('Imate li parking?');
  });
  it('out-of-stock products are labelled', () => {
    expect(site.liveProducts(basta()).find((p) => p.name === 'Vaza od gline')!.description).toMatch(/nema na stanju/i);
  });
  it('natural-language command edits the draft; setFeature is ignored', () => {
    const b = salon(); const doc = b.site.draft!;
    const r = site.command(doc, 'Promeni naslov u „Dobrodošli u Lavandu"', doc.pages[0].id);
    expect(r.ops.length).toBeGreaterThan(0);
    expect(JSON.stringify(r.doc)).toContain('Dobrodošli u Lavandu');
    const c = site.command(doc, 'Promeni glavnu boju u zelenu', doc.pages[0].id);
    expect(c.doc.theme.colors.primary).not.toBe(doc.theme.colors.primary);
    const f = site.command(doc, 'Uključi chat na sajtu', doc.pages[0].id);
    expect(f.ops.some((o) => (o as { op: string }).op === 'setFeature')).toBe(false);
  });
  it('quality check reports an error when contact data is missing', () => {
    const b = structuredClone(salon()); b.profile.phone = ''; b.profile.email = ''; b.profile.address = '';
    const q = site.quality(b.site.draft!, b);
    expect(q.issues.some((i) => /kontakt/i.test(i.message))).toBe(true);
    expect(q.score).toBeLessThan(site.quality(salon().site.draft!, salon()).score);
  });
});

describe('rule-based agents (no AI model)', () => {
  it('ecommerce agent flags zero and low stock', () => {
    const ids = recs.rules(basta()).map((r) => r.id);
    expect(ids.some((i) => i.startsWith('oos-'))).toBe(true);
    expect(ids.some((i) => i.startsWith('low-'))).toBe(true);
  });
  it('emergency stop hides every recommendation', () => {
    const b = structuredClone(basta()); expect(recs.visibleRecs(b).length).toBeGreaterThan(0);
    b.stopped = true; expect(recs.visibleRecs(b)).toEqual([]);
  });
  it('disabled agent produces nothing; observe mode is reported', () => {
    const b = structuredClone(basta());
    b.agents.ecommerce.enabled = false;
    expect(recs.visibleRecs(b).some((r) => r.agent === 'ecommerce')).toBe(false);
    b.agents.ecommerce = { enabled: true, mode: 'observe' };
    expect(recs.visibleRecs(b).filter((r) => r.agent === 'ecommerce').every((r) => r.mode === 'observe')).toBe(true);
  });
  it('manager answers known intents and is honest about unknown ones', () => {
    expect(recs.ask(basta(), 'zalihe')).toContain('Vaza od gline: 0');
    expect(recs.ask(basta(), 'koji je smisao života')).toMatch(/ne AI model/);
  });
  it('reply suggestions come only from Business Brain / profile data', () => {
    expect(suggestReply(salon(), 'Koliko košta farbanje kose?').text).toContain(money(450000));
    expect(suggestReply(salon(), 'Da li radite subotom?').basis).toMatch(/radno vreme/);
    expect(suggestReply(basta(), 'Koliko traje dostava?').text).toMatch(/1 do 3 radna dana/);
    expect(suggestReply(salon(), 'Imate li parking?').basis).toMatch(/Opšti šablon/);
  });
});

describe('util', () => {
  it('parses prices', () => {
    expect(parsePrice('')).toBeNull();
    expect(parsePrice('1.800')).toBe(180000);
    expect(parsePrice('12,50')).toBe(1250);
    expect(Number.isNaN(parsePrice('abc'))).toBe(true);
  });
  it('new business has no fake data', () => {
    const b = newBusiness({ name: ' X ', siteType: 'service', industry: 'beauty' });
    expect(b.profile.name).toBe('X'); expect(b.services).toEqual([]); expect(b.facts).toEqual([]);
  });
});

describe('Website Builder R0 (demo adapter)', () => {
  it('an explicitly chosen colour wins over the profile colour when the style changes', () => {
    const doc = salon().site.draft!;
    const red = site.setColors(doc, { primary: '#b3261e' });
    expect(red.theme.brandColor).toBe('#b3261e');
    expect(site.setDirection(red, 'moderno', '#123456').theme.colors.primary).toBe('#b3261e');
  });
  it('without a site colour the profile brand colour is used for the new style', () => {
    const doc = { ...salon().site.draft!, theme: buildTheme(DIRECTIONS[0]) }; // stock palette, no site brand colour
    expect(doc.theme.brandColor).toBeUndefined();
    expect(site.setDirection(doc, 'moderno', '#0a7d4f').theme.colors.primary).toBe('#0a7d4f');
    expect(site.setDirection(doc, 'moderno').theme.colors.primary).toBe('#2952e3');
  });
  it('commands apply only when fully understood; tamnoplava is dark blue', () => {
    const doc = salon().site.draft!;
    const mixed = site.command(doc, 'promeni boju u tamnoplavu i dodaj testimonijale', 'home');
    expect(mixed.safe).toBe(false); expect(mixed.ops).toEqual([]); expect(site.sameDoc(mixed.doc, doc)).toBe(true); expect(mixed.message).toMatch(/Ništa nije primenjeno/);
    const ok = site.command(doc, 'promeni boju u tamnoplavu', 'home');
    expect(ok.safe).toBe(true); expect(ok.doc.theme.colors.primary).toBe('#1d3d6e');
    const chat = site.command(doc, 'uključi chat', 'home');
    expect(chat.ops).toEqual([]); expect(chat.message).toMatch(/nisu deo ove faze/);
  });
  it('a product-image command never adds a decorative gallery', () => {
    const b = basta(); const doc = site.proposals(b)[0].doc;
    const r = site.command(doc, 'dodaj sliku proizvoda ' + b.products[0].name, 'home', { products: b.products.map((x) => ({ id: x.id, name: x.name })) });
    expect(r.ops).toEqual([]); expect(r.message).toMatch(/katalogu/);
  });
});
