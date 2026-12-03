/**
 * Pure (database-free) part of the Business Brain: the snapshot shape and day names.
 * Kept separate so the site generator/renderer can also run in the browser (static demo, apps/web/demo).
 */
export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export const DAY_SR: Record<string, string> = { mon: 'Ponedeljak', tue: 'Utorak', wed: 'Sreda', thu: 'Četvrtak', fri: 'Petak', sat: 'Subota', sun: 'Nedelja' };

export interface SnapshotFact { id: string; category: string; key: string; value: any; status: string; provenance: string; source_ref: string | null; confidence: number | null }

/** Structured view of confirmed facts used by the site generator, AI manager and voice agent. */
export interface BrainSnapshot {
  name: string; industry: string; modes: string[]; region: any;
  tagline?: string; description?: string;
  services: any[]; hours: any[]; address: any; phone?: string; email?: string;
  policies: any[]; faq: any[];
  brand: { primaryColor?: string; tone?: string; style?: string };
  audience?: string;
  facts: SnapshotFact[];
}
