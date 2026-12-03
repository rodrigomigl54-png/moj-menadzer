import type { Db } from '../../db/pool.js';
import { contrast } from './design.js';
import type { SiteDoc } from './schema.js';

export interface QualityIssue { severity: 'error' | 'warning'; code: string; message: string }
const PLACEHOLDER = /(lorem ipsum|\btodo\b|\bxxx\b|\[\s*(ime|naziv|cena|adresa)\s*\]|placeholder)/i;

/** Quality gates (doc 11 §8). Errors block publishing; warnings are shown to the owner. */
export async function qualityCheck(db: Db, doc: SiteDoc): Promise<{ score: number; issues: QualityIssue[] }> {
  const issues: QualityIssue[] = [];
  const add = (severity: QualityIssue['severity'], code: string, message: string) => issues.push({ severity, code, message });
  const c = doc.theme.colors;
  if (contrast(c.text, c.bg) < 4.5) add('error', 'contrast_text', 'Kontrast teksta i pozadine je ispod WCAG AA (4.5:1).');
  if (contrast(c.muted, c.bg) < 4.5) add('error', 'contrast_muted', 'Kontrast sporednog teksta je ispod 4.5:1.');
  if (contrast(c.primaryText, c.primary) < 4.5) add('error', 'contrast_button', 'Tekst na dugmadima nije dovoljno čitljiv (4.5:1).');
  if (doc.meta.title.length < 10 || doc.meta.title.length > 65) add('warning', 'seo_title', 'SEO naslov bi trebalo da ima 10–65 karaktera.');
  if (doc.meta.description.length < 50 || doc.meta.description.length > 165) add('warning', 'seo_description', 'SEO opis bi trebalo da ima 50–165 karaktera.');
  for (const p of doc.pages) {
    if (!p.sections.length) add('error', 'empty_page', `Stranica „${p.title}” je prazna.`);
    if (p.sections[0]?.type !== 'hero' && p.id !== 'terms' && p.id !== 'contact') add('warning', 'no_h1', `Stranica „${p.title}” nema uvodni naslov (H1).`);
    for (const s of p.sections) {
      const txt = JSON.stringify(s.props);
      if (PLACEHOLDER.test(txt)) add('error', 'placeholder', `Sekcija „${s.type}” na stranici „${p.title}” sadrži privremeni tekst.`);
      if (s.type === 'about' && !s.props.body?.trim()) add('error', 'empty_about', 'Sekcija „O nama” nema tekst.');
      if (s.props.imageMediaId && !s.props.imageAlt?.trim()) add('error', 'alt_missing', 'Slika nema alternativni tekst (pristupačnost).');
    }
  }
  // Every fact the site relies on must still be confirmed in the Business Brain.
  const factIds = new Set<string>();
  for (const p of doc.pages) for (const s of p.sections) { for (const id of s.props.factIds ?? []) factIds.add(id); for (const it of s.props.items ?? []) if (it.factId) factIds.add(it.factId); }
  if (factIds.size) {
    const ok = new Set((await db.query("SELECT id FROM brain_facts WHERE id = ANY($1) AND status = 'confirmed'", [[...factIds]])).rows.map((r) => r.id));
    const stale = [...factIds].filter((id) => !ok.has(id));
    if (stale.length) add('error', 'unconfirmed_facts', `Sajt koristi ${stale.length} podatak/podatka koji više nisu potvrđeni u Business Brain-u (izmenjeni ili obrisani). Osvežite sadržaj.`);
  }
  const confirmed = (await db.query("SELECT category, count(*)::int AS n FROM brain_facts WHERE status = 'confirmed' GROUP BY category")).rows;
  const has = (cat: string) => confirmed.some((r) => r.category === cat && r.n > 0);
  if (!has('contact') && !has('location')) add('warning', 'no_contact', 'Nema potvrđenih kontakt podataka — kupci neće znati kako da vas kontaktiraju.');
  if (doc.siteType !== 'service') {
    const prods = Number((await db.query("SELECT count(*) FROM products WHERE status = 'active'")).rows[0].count);
    if (!prods) add('error', 'no_products', 'Prodavnica nema nijedan aktivan proizvod.');
    if (doc.siteType === 'physical_store') {
      const rates = Number((await db.query('SELECT count(*) FROM shipping_rates WHERE active')).rows[0].count);
      if (!rates) add('error', 'no_shipping', 'Nema aktivnog načina dostave.');
    }
    if (!has('policy')) add('warning', 'no_policies', 'Nisu uneti uslovi kupovine / povraćaja — preporuka je da ih dodate pre stvarne prodaje (proverite sa pravnikom).');
    if (!doc.pages.some((p) => p.id === 'terms')) add('error', 'no_terms_page', 'Prodavnica mora imati stranicu sa uslovima kupovine.');
  }
  const score = Math.max(0, 100 - issues.filter((i) => i.severity === 'error').length * 25 - issues.filter((i) => i.severity === 'warning').length * 5);
  return { score, issues };
}
