import type { Theme } from './schema.js';

// ── colour maths (WCAG 2.x relative luminance & contrast) ──
const hex2rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = (r: number[]) => '#' + r.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export function luminance(h: string) {
  const [r, g, b] = hex2rgb(h).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string) { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); }
export function mix(a: string, b: string, t: number) { const A = hex2rgb(a), B = hex2rgb(b); return rgb2hex(A.map((v, i) => v + (B[i] - v) * t)); }
/** Darken/lighten a colour until it reaches the target contrast against `against`. */
export function ensureContrast(color: string, against: string, target = 4.5) {
  if (contrast(color, against) >= target) return color;
  const towards = luminance(against) > 0.4 ? '#000000' : '#ffffff';
  for (let t = 0.05; t <= 1; t += 0.05) { const c = mix(color, towards, t); if (contrast(c, against) >= target) return c; }
  return towards;
}
export const readableOn = (bg: string) => (contrast('#ffffff', bg) >= contrast('#111111', bg) ? '#ffffff' : '#111111');

export interface Direction {
  key: string; sr: string; description: string; mode: 'light' | 'dark'; base: { bg: string; surface: string; text: string; muted: string; primary: string; accent: string };
  fonts: Theme['fonts']; radius: number; density: Theme['density']; art: Theme['art']; heroVariant: string; servicesVariant: string; fits: string[];
}

export const DIRECTIONS: Direction[] = [
  { key: 'elegantno', sr: 'Elegantno', description: 'Serifni naslovi, prigušeni tonovi i zlatni akcenat — utisak kvaliteta i smirenosti.', mode: 'light',
    base: { bg: '#faf7f2', surface: '#ffffff', text: '#2b2522', muted: '#6b625b', primary: '#7a5c3e', accent: '#b8955a' }, fonts: { heading: 'serif', body: 'sans' }, radius: 4, density: 'airy', art: 'rings', heroVariant: 'split', servicesVariant: 'list', fits: ['beauty', 'hotel', 'professional', 'retail_cosmetics', 'retail_furniture'] },
  { key: 'moderno', sr: 'Moderno i odlučno', description: 'Jak kontrast, krupna tipografija i jasna dugmad — za brz utisak i akciju.', mode: 'light',
    base: { bg: '#ffffff', surface: '#f3f4f6', text: '#111827', muted: '#4b5563', primary: '#2952e3', accent: '#f59e0b' }, fonts: { heading: 'sans', body: 'sans' }, radius: 10, density: 'normal', art: 'grid', heroVariant: 'centered', servicesVariant: 'cards', fits: ['retail_electronics', 'agency', 'digital_education', 'digital_resources', 'repair'] },
  { key: 'toplo', sr: 'Toplo i domaće', description: 'Zemljani tonovi i mekani oblici — prijatno, porodično, gostoljubivo.', mode: 'light',
    base: { bg: '#fff8f0', surface: '#ffffff', text: '#3a2a1e', muted: '#7a6150', primary: '#b4532a', accent: '#5f7a3a' }, fonts: { heading: 'slab', body: 'sans' }, radius: 14, density: 'normal', art: 'waves', heroVariant: 'banner', servicesVariant: 'cards', fits: ['restaurant', 'hotel', 'retail_general', 'retail_furniture'] },
  { key: 'sveze', sr: 'Sveže i lagano', description: 'Svetli pastelni tonovi i puno prostora — vedro i pristupačno.', mode: 'light',
    base: { bg: '#f5fbfa', surface: '#ffffff', text: '#173a3a', muted: '#4a6b6b', primary: '#0f8a7e', accent: '#ef8f7a' }, fonts: { heading: 'rounded', body: 'rounded' }, radius: 18, density: 'airy', art: 'blobs', heroVariant: 'split', servicesVariant: 'cards', fits: ['beauty', 'retail_cosmetics', 'digital_education', 'general'] },
  { key: 'minimalisticko', sr: 'Minimalističko', description: 'Crno-belo, tanke linije i fokus na sadržaj — bez suvišnih ukrasa.', mode: 'light',
    base: { bg: '#ffffff', surface: '#fafafa', text: '#0a0a0a', muted: '#525252', primary: '#0a0a0a', accent: '#a3a3a3' }, fonts: { heading: 'sans', body: 'sans' }, radius: 0, density: 'airy', art: 'stripes', heroVariant: 'minimal', servicesVariant: 'table', fits: ['professional', 'agency', 'retail_fashion', 'digital_resources'] },
  { key: 'razigrano', sr: 'Razigrano', description: 'Živahne boje i zaobljeni elementi — energično i prijateljski.', mode: 'light',
    base: { bg: '#fffdf5', surface: '#ffffff', text: '#1f1a3a', muted: '#55507a', primary: '#7c3aed', accent: '#f43f5e' }, fonts: { heading: 'rounded', body: 'rounded' }, radius: 22, density: 'normal', art: 'blobs', heroVariant: 'centered', servicesVariant: 'cards', fits: ['retail_general', 'digital_education', 'restaurant', 'retail_fashion'] },
  { key: 'profesionalno', sr: 'Profesionalno', description: 'Tamnoplava paleta i uredna struktura — poverenje i stručnost.', mode: 'light',
    base: { bg: '#f7f9fc', surface: '#ffffff', text: '#0f1e36', muted: '#4a5a73', primary: '#1d3d6e', accent: '#2a9d8f' }, fonts: { heading: 'sans', body: 'sans' }, radius: 6, density: 'normal', art: 'grid', heroVariant: 'split', servicesVariant: 'table', fits: ['professional', 'repair', 'agency', 'retail_electronics'] },
  { key: 'tamno', sr: 'Tamno i luksuzno', description: 'Tamna pozadina i svetli akcenti — upečatljivo, noćna atmosfera.', mode: 'dark',
    base: { bg: '#121212', surface: '#1e1e1e', text: '#f2f2f2', muted: '#b3b3b3', primary: '#e0b65a', accent: '#8fb3ff' }, fonts: { heading: 'serif', body: 'sans' }, radius: 8, density: 'airy', art: 'rings', heroVariant: 'banner', servicesVariant: 'list', fits: ['restaurant', 'beauty', 'retail_fashion', 'hotel'] },
];
export const directionByKey = (k: string) => DIRECTIONS.find((d) => d.key === k);

/**
 * Build a theme from a style direction. The brand colour (if any) is the main colour in EVERY direction; it is only
 * lightened/darkened as much as needed for contrast on that direction's background. An explicit accent is kept too.
 */
export function buildTheme(d: Direction, brandPrimary?: string, accent?: string): Theme {
  const b = d.base;
  const bg = b.bg, surface = b.surface;
  const text = ensureContrast(b.text, bg, 7);
  const muted = ensureContrast(b.muted, bg, 4.5);
  const brand = brandPrimary && /^#[0-9a-f]{6}$/i.test(brandPrimary) ? brandPrimary.toLowerCase() : undefined;
  const acc = accent && /^#[0-9a-f]{6}$/i.test(accent) ? accent.toLowerCase() : undefined;
  let primary = ensureContrast(brand ?? b.primary, bg, 3); // large UI elements: 3:1
  let primaryText = readableOn(primary);
  if (contrast(primaryText, primary) < 4.5) { primary = ensureContrast(primary, primaryText, 4.5); primaryText = readableOn(primary); }
  const theme: Theme = { direction: d.key, mode: d.mode, colors: { bg, surface, text, muted, primary, primaryText, accent: acc ?? b.accent, border: mix(bg, text, 0.15) },
    fonts: d.fonts, radius: d.radius, scale: 1, density: d.density, art: d.art };
  if (brand) theme.brandColor = brand;
  if (acc) theme.accentColor = acc;
  return theme;
}

/**
 * The brand colour of an existing theme. Newer documents store it (`brandColor`); for older documents it is inferred:
 * if the main colour differs from what the direction would produce on its own, it was a brand/owner colour.
 */
export function inferBrandColor(t: Theme): string | undefined {
  if (t.brandColor) return t.brandColor;
  const d = DIRECTIONS.find((x) => x.key === t.direction);
  if (!d) return t.colors.primary;
  return buildTheme(d).colors.primary === t.colors.primary ? undefined : t.colors.primary;
}

/** Recompute dependent colours after an edit so contrast never drops below WCAG AA. */
export function normalizeTheme(t: Theme): Theme {
  const c = { ...t.colors };
  c.text = ensureContrast(c.text, c.bg, 7);
  c.muted = ensureContrast(c.muted, c.bg, 4.5);
  c.primary = ensureContrast(c.primary, c.bg, 3);
  c.primaryText = readableOn(c.primary);
  if (contrast(c.primaryText, c.primary) < 4.5) c.primary = ensureContrast(c.primary, c.primaryText, 4.5);
  c.border = mix(c.bg, c.text, 0.15);
  return { ...t, colors: c };
}

export const FONT_STACKS: Record<string, string> = {
  serif: "Georgia, 'Times New Roman', 'Liberation Serif', serif", sans: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', Arial, sans-serif",
  rounded: "ui-rounded, 'Nunito', 'Varela Round', system-ui, sans-serif", mono: "ui-monospace, 'DejaVu Sans Mono', Menlo, monospace", slab: "'Roboto Slab', 'Rockwell', 'DejaVu Serif', Georgia, serif",
};

// ── deterministic generative art (decorative SVG, no external images) ──
function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
export function seedFrom(s: string) { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; }

export function artSvg(kind: Theme['art'], colors: Theme['colors'], seed: number, w = 800, h = 600) {
  const r = rng(seed);
  const pal = [colors.primary, colors.accent, mix(colors.primary, colors.bg, 0.5), mix(colors.accent, colors.bg, 0.4)];
  const pick = () => pal[Math.floor(r() * pal.length)];
  let shapes = '';
  if (kind === 'blobs') for (let i = 0; i < 6; i++) shapes += `<circle cx="${(r() * w).toFixed(0)}" cy="${(r() * h).toFixed(0)}" r="${(60 + r() * 180).toFixed(0)}" fill="${pick()}" opacity="${(0.35 + r() * 0.4).toFixed(2)}"/>`;
  if (kind === 'rings') for (let i = 0; i < 7; i++) shapes += `<circle cx="${(w * (0.3 + r() * 0.4)).toFixed(0)}" cy="${(h * (0.3 + r() * 0.4)).toFixed(0)}" r="${(40 + i * 45).toFixed(0)}" fill="none" stroke="${pick()}" stroke-width="${(2 + r() * 10).toFixed(1)}" opacity="0.7"/>`;
  if (kind === 'grid') for (let x = 0; x < 8; x++) for (let y = 0; y < 6; y++) if (r() > 0.45) shapes += `<rect x="${x * 100 + 10}" y="${y * 100 + 10}" width="80" height="80" rx="${r() > 0.5 ? 40 : 6}" fill="${pick()}" opacity="${(0.3 + r() * 0.6).toFixed(2)}"/>`;
  if (kind === 'waves') for (let i = 0; i < 6; i++) { const y = 80 + i * 90; shapes += `<path d="M0 ${y} C ${w * 0.25} ${y - 60 - r() * 60}, ${w * 0.75} ${y + 60 + r() * 60}, ${w} ${y} L ${w} ${h} L 0 ${h} Z" fill="${pick()}" opacity="0.35"/>`; }
  if (kind === 'stripes') for (let i = 0; i < 14; i++) shapes += `<rect x="${i * 60}" y="0" width="${(8 + r() * 30).toFixed(0)}" height="${h}" fill="${pick()}" opacity="${(0.25 + r() * 0.5).toFixed(2)}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"><rect width="${w}" height="${h}" fill="${colors.surface}"/>${shapes}</svg>`;
}
