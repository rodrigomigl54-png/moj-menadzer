import { z } from 'zod';

export const SECTION_TYPES = ['hero', 'services', 'products', 'about', 'values', 'hours', 'contact', 'faq', 'cta', 'gallery', 'policies', 'inquiry'] as const;
export type SectionType = (typeof SECTION_TYPES)[number];
export const SECTION_SR: Record<SectionType, string> = {
  hero: 'Uvodna sekcija', services: 'Usluge i cene', products: 'Proizvodi', about: 'O nama', values: 'Zašto mi', hours: 'Radno vreme', contact: 'Kontakt',
  faq: 'Česta pitanja', cta: 'Poziv na akciju', gallery: 'Galerija', policies: 'Uslovi i pravila', inquiry: 'Forma za upit',
};
export const VARIANTS: Record<SectionType, string[]> = {
  hero: ['split', 'centered', 'banner', 'minimal'], services: ['cards', 'list', 'table'], products: ['grid', 'list', 'featured'], about: ['text', 'split'],
  values: ['icons', 'numbered'], hours: ['table', 'compact'], contact: ['card', 'split'], faq: ['accordion', 'list'], cta: ['band', 'card'],
  gallery: ['mosaic', 'strip'], policies: ['list'], inquiry: ['form'],
};

const text = (max: number) => z.string().max(max);
export const sectionSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{3,40}$/), type: z.enum(SECTION_TYPES), variant: z.string().max(20),
  props: z.object({
    heading: text(120).optional(), subheading: text(300).optional(), body: text(3000).optional(),
    ctaLabel: text(40).optional(), ctaTarget: z.enum(['contact', 'products', 'services', 'inquiry', 'call']).optional(),
    items: z.array(z.object({ title: text(120), text: text(500).optional(), priceMinor: z.number().int().min(0).optional(), currency: text(3).optional(), factId: z.string().uuid().optional() })).max(40).optional(),
    imageMediaId: z.string().uuid().nullable().optional(), imageAlt: text(160).optional(), artSeed: z.number().int().optional(),
    limit: z.number().int().min(1).max(48).optional(), categoryId: z.string().uuid().nullable().optional(),
    factIds: z.array(z.string().uuid()).max(60).optional(),
  }).strict(),
});
export type Section = z.infer<typeof sectionSchema>;

export const colorHex = z.string().regex(/^#[0-9a-f]{6}$/);
export const themeSchema = z.object({
  direction: z.string().max(30), mode: z.enum(['light', 'dark']),
  colors: z.object({ bg: colorHex, surface: colorHex, text: colorHex, muted: colorHex, primary: colorHex, primaryText: colorHex, accent: colorHex, border: colorHex }),
  fonts: z.object({ heading: z.enum(['serif', 'sans', 'rounded', 'mono', 'slab']), body: z.enum(['serif', 'sans', 'rounded']) }),
  radius: z.number().int().min(0).max(28), scale: z.number().min(0.85).max(1.3), density: z.enum(['compact', 'normal', 'airy']), art: z.enum(['blobs', 'waves', 'grid', 'rings', 'stripes']),
  /** The business's brand colour as chosen (before contrast correction). Survives style changes. Optional: older documents lack it. */
  brandColor: colorHex.optional(),
  /** An explicitly chosen accent colour. Survives style changes. Optional. */
  accentColor: colorHex.optional(),
});
export type Theme = z.infer<typeof themeSchema>;

export const pageSchema = z.object({ id: z.string().regex(/^[a-z0-9-]{2,40}$/), slug: z.string().regex(/^[a-z0-9-]{0,40}$/), title: text(80), navLabel: text(30), sections: z.array(sectionSchema).max(20) });
export const siteDocSchema = z.object({
  schemaVersion: z.literal(1), siteType: z.enum(['service', 'physical_store', 'digital_store']), lang: z.enum(['sr-Latn', 'sr-Cyrl']),
  meta: z.object({ title: text(70), description: text(170), businessName: text(160) }),
  theme: themeSchema, pages: z.array(pageSchema).min(1).max(8),
  features: z.object({ cart: z.boolean(), chat: z.boolean(), voice: z.boolean() }),
});
export type SiteDoc = z.infer<typeof siteDocSchema>;
export type Page = z.infer<typeof pageSchema>;
