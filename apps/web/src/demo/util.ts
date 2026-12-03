/** Small helpers shared by the demo modules (no network, no storage). */
export function uid(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
export const nowIso = () => new Date().toISOString();

export const money = (minor: number | null | undefined) => minor === null || minor === undefined ? 'na upit'
  : `${new Intl.NumberFormat('sr-Latn-RS', { maximumFractionDigits: 2, minimumFractionDigits: minor % 100 ? 2 : 0 }).format(minor / 100)} RSD`;
/** "1.500", "1500,50", "1 500" → minor units; null for empty; NaN for invalid. */
export function parsePrice(s: string): number | null {
  const t = s.trim().replace(/\s/g, '').replace(/rsd|din\.?/i, '');
  if (!t) return null;
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(t)) return NaN;
  const [a, b = ''] = t.split(',');
  return Number(a.replace(/\./g, '')) * 100 + Number(b.padEnd(2, '0') || 0);
}
export const priceInput = (minor: number | null) => minor === null ? '' : new Intl.NumberFormat('sr-Latn-RS', { maximumFractionDigits: 2 }).format(minor / 100);
export const when = (iso: string) => new Date(iso).toLocaleString('sr-Latn-RS', { dateStyle: 'medium', timeStyle: 'short' });
export const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'upravo sada'; if (m < 60) return `pre ${m} min`;
  const h = Math.round(m / 60); if (h < 24) return `pre ${h} h`;
  const d = Math.round(h / 24); return d === 1 ? 'juče' : `pre ${d} dana`;
};
export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
export const isPhone = (s: string) => /^\+?[0-9 ()\/-]{6,20}$/.test(s);
