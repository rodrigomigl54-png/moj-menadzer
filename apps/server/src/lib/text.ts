const CYR = 'АБВГДЂЕЖЗИЈКЛЉМНЊОПРСТЋУФХЦЧЏШабвгдђежзијклљмнњопрстћуфхцчџш';
const LAT = ['A','B','V','G','D','Đ','E','Ž','Z','I','J','K','L','Lj','M','N','Nj','O','P','R','S','T','Ć','U','F','H','C','Č','Dž','Š',
  'a','b','v','g','d','đ','e','ž','z','i','j','k','l','lj','m','n','nj','o','p','r','s','t','ć','u','f','h','c','č','dž','š'];

/** Serbian Cyrillic → Latin (deterministic, one-to-one). */
export function cyrToLat(s: string): string {
  let out = '';
  for (const ch of s) { const i = CYR.indexOf(ch); out += i >= 0 ? LAT[i] : ch; }
  return out;
}
/** Serbian Latin → Cyrillic, digraphs first (lj, nj, dž). */
export function latToCyr(s: string): string {
  const pairs: [string, string][] = [];
  for (let i = 0; i < CYR.length; i++) pairs.push([LAT[i], CYR[i]]);
  pairs.sort((a, b) => b[0].length - a[0].length);
  let out = '', i = 0;
  outer: while (i < s.length) {
    for (const [l, c] of pairs) {
      if (s.startsWith(l, i)) { out += c; i += l.length; continue outer; }
      if (l.length > 1 && s.substr(i, l.length).toLowerCase() === l.toLowerCase() && l[0] === l[0].toUpperCase()) { out += c; i += l.length; continue outer; }
    }
    out += s[i]; i++;
  }
  return out;
}
/** Lowercase, Cyrillic→Latin, strip diacritics: for matching Serbian commands. */
export function normalize(s: string): string {
  return cyrToLat(s).toLowerCase().replace(/[čć]/g, 'c').replace(/đ/g, 'dj').replace(/š/g, 's').replace(/ž/g, 'z').replace(/\s+/g, ' ').trim();
}
export function slugify(s: string): string {
  return normalize(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'stavka';
}
export function escapeHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
/** Format minor units as Serbian money, e.g. 150000 RSD → "1.500 RSD". */
export function formatMoney(minor: number, currency = 'RSD'): string {
  const major = minor / 100;
  const s = new Intl.NumberFormat('sr-Latn-RS', { minimumFractionDigits: major % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(major);
  return `${s} ${currency}`;
}
/** Parse a Serbian price string ("1.500 din", "1500,50", "2.000 RSD") into minor units. */
export function parsePriceToMinor(s: string): number | null {
  const m = s.replace(/\s/g, '').match(/(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?/);
  if (!m) return null;
  const major = Number(m[1].replace(/\./g, ''));
  const frac = m[2] ? Number(m[2].padEnd(2, '0')) : 0;
  return major * 100 + frac;
}
