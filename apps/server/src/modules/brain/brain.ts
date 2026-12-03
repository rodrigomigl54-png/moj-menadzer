import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Db } from '../../db/pool.js';
import { withTenant } from '../../db/tenant.js';
import { parse, tenantOf, idParams } from '../../lib/http.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { normalize, parsePriceToMinor, slugify } from '../../lib/text.js';
import { audit } from '../audit.js';
import { config } from '../../config.js';
import { registerExecutor, requestAction, type Tenant } from '../policy/gateway.js';

export const FACT_CATEGORIES = ['identity', 'service', 'product', 'hours', 'location', 'contact', 'policy', 'faq', 'brand', 'audience', 'website'] as const;
/** Categories where a key may hold only one confirmed value at a time. */
const SINGLE_VALUED = new Set(['identity', 'hours', 'location', 'contact', 'brand', 'audience', 'policy', 'website']);
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export const DAY_SR: Record<string, string> = { mon: 'Ponedeljak', tue: 'Utorak', wed: 'Sreda', thu: 'Četvrtak', fri: 'Petak', sat: 'Subota', sun: 'Nedelja' };

const factValue = z.record(z.string(), z.unknown()).refine((v) => JSON.stringify(v).length <= 4000, 'Vrednost je predugačka.');
const factInput = z.object({ category: z.enum(FACT_CATEGORIES), key: z.string().trim().min(1).max(80), value: factValue });

export interface Fact { id: string; category: string; key: string; value: any; status: string; provenance: string; source_ref: string | null; confidence: number | null }

export async function confirmedFacts(db: Db): Promise<Fact[]> {
  return (await db.query("SELECT id, category, key, value, status, provenance, source_ref, confidence FROM brain_facts WHERE status = 'confirmed' ORDER BY category, created_at")).rows;
}

/** Structured view of confirmed facts used by the site generator, AI manager and voice agent. */
export async function brainSnapshot(db: Db) {
  const facts = await confirmedFacts(db);
  const get = (c: string, k: string) => facts.find((f) => f.category === c && f.key === k)?.value;
  const b = (await db.query('SELECT name, industry, modes, region FROM businesses WHERE id = app_business_id()')).rows[0];
  return {
    name: get('identity', 'name')?.text ?? b.name, industry: b.industry, modes: b.modes, region: b.region,
    tagline: get('identity', 'tagline')?.text as string | undefined,
    description: get('identity', 'description')?.text as string | undefined,
    services: facts.filter((f) => f.category === 'service').map((f) => ({ factId: f.id, ...f.value })),
    hours: DAYS.map((d) => ({ day: d, factId: facts.find((f) => f.category === 'hours' && f.key === d)?.id, ...(get('hours', d) ?? {}) })).filter((h) => h.factId),
    address: get('location', 'address'), phone: get('contact', 'phone')?.text, email: get('contact', 'email')?.text,
    policies: facts.filter((f) => f.category === 'policy').map((f) => ({ factId: f.id, key: f.key, ...f.value })),
    faq: facts.filter((f) => f.category === 'faq').map((f) => ({ factId: f.id, ...f.value })),
    brand: { primaryColor: get('brand', 'primary_color')?.hex as string | undefined, tone: get('brand', 'tone')?.text as string | undefined, style: get('brand', 'style')?.text as string | undefined },
    audience: get('audience', 'primary')?.text as string | undefined,
    facts,
  };
}
export type BrainSnapshot = Awaited<ReturnType<typeof brainSnapshot>>;

/** Keyword retrieval over confirmed facts (no embedding model available locally — documented). */
export async function searchFacts(db: Db, query: string, limit = 5) {
  const terms = normalize(query).split(/[^a-z0-9]+/).filter((t) => t.length > 2);
  const facts = await confirmedFacts(db);
  return facts.map((f) => {
    const hay = normalize(`${f.category} ${f.key} ${JSON.stringify(f.value)}`);
    return { f, score: terms.reduce((s, t) => s + (hay.includes(t) ? (t.length > 4 ? 2 : 1) : 0), 0) };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.f);
}

export async function upsertConfirmedFact(db: Db, t: Tenant, input: z.infer<typeof factInput>, provenance: string, replace = false) {
  if (SINGLE_VALUED.has(input.category)) {
    const existing = (await db.query("SELECT id, value FROM brain_facts WHERE category = $1 AND key = $2 AND status = 'confirmed'", [input.category, input.key])).rows[0];
    if (existing && JSON.stringify(existing.value) !== JSON.stringify(input.value)) {
      if (!replace) throw conflict(`Već postoji potvrđena vrednost za "${input.category}/${input.key}". Potvrdite zamenu.`);
      await db.query("UPDATE brain_facts SET status = 'outdated', updated_at = now() WHERE id = $1", [existing.id]);
    } else if (existing) return existing.id;
  }
  const r = await db.query(`INSERT INTO brain_facts(business_id, category, key, value, status, provenance, confirmed_at) VALUES ($1,$2,$3,$4,'confirmed',$5, now()) RETURNING id`,
    [t.businessId, input.category, input.key, JSON.stringify(input.value), provenance]);
  await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'brain.fact.confirmed', subjectType: 'fact', subjectId: r.rows[0].id, data: { category: input.category, key: input.key } });
  return r.rows[0].id as string;
}

// Executor: agents may only PROPOSE facts; they enter as unverified and are never used as truth until the owner confirms.
registerExecutor('brain.fact.propose', {
  schema: factInput.extend({ sourceRef: z.string().max(200).optional(), confidence: z.number().min(0).max(1).optional(), provenance: z.enum(['document', 'website', 'research', 'ai']).default('ai') }),
  async execute(db, t, p) {
    const dup = await db.query('SELECT id FROM brain_facts WHERE category = $1 AND key = $2 AND value = $3::jsonb', [p.category, p.key, JSON.stringify(p.value)]);
    if (dup.rowCount) return { verified: true, summary: 'Činjenica već postoji — nije dodata ponovo.', data: { factId: dup.rows[0].id, duplicate: true } };
    const r = await db.query(`INSERT INTO brain_facts(business_id, category, key, value, status, provenance, source_ref, confidence) VALUES ($1,$2,$3,$4,'unverified',$5,$6,$7) RETURNING id`,
      [t.businessId, p.category, p.key, JSON.stringify(p.value), p.provenance, p.sourceRef ?? null, p.confidence ?? null]);
    return { verified: true, summary: `Predložena nepotvrđena činjenica (${p.category}).`, data: { factId: r.rows[0].id } };
  },
});

// ───────────── deterministic document extraction (Serbian) ─────────────
const DAY_PATTERNS: [RegExp, string[]][] = [
  [/pon(edeljak)?\s*[-–do]+\s*pet(ak)?/, ['mon', 'tue', 'wed', 'thu', 'fri']], [/pon(edeljak)?\s*[-–do]+\s*sub(ota)?/, ['mon', 'tue', 'wed', 'thu', 'fri', 'sat']],
  [/radnim danima/, ['mon', 'tue', 'wed', 'thu', 'fri']], [/\bsub(ota|otom)?\b/, ['sat']], [/\bned(elja|eljom)?\b/, ['sun']],
  [/\bpon(edeljak)?\b/, ['mon']], [/\buto(rak)?\b/, ['tue']], [/\bsre(da)?\b/, ['wed']], [/\bcet(vrtak)?\b/, ['thu']], [/\bpet(ak)?\b/, ['fri']],
];
export interface Candidate { category: string; key: string; value: Record<string, unknown>; line: string; confidence: number }

export function extractCandidates(text: string): Candidate[] {
  const out: Candidate[] = [];
  for (const raw of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 500)) {
    const line = raw.slice(0, 300);
    const n = normalize(line);
    const email = line.match(/[\w.+-]+@[\w-]+\.[\w.]+/);
    if (email) { out.push({ category: 'contact', key: 'email', value: { text: email[0].toLowerCase() }, line, confidence: 0.9 }); continue; }
    const phone = line.match(/(\+381|0)[\s\/-]?\d{2}[\s\/-]?\d{3}[\s\/-]?\d{3,4}/);
    if (phone && /(tel|telefon|mob|poziv|kontakt)/.test(n)) { out.push({ category: 'contact', key: 'phone', value: { text: phone[0] }, line, confidence: 0.85 }); continue; }
    if (/^adresa\s*:/.test(n)) { out.push({ category: 'location', key: 'address', value: { text: line.split(':').slice(1).join(':').trim() }, line, confidence: 0.8 }); continue; }
    const hours = n.match(/(\d{1,2})(?::(\d{2}))?\s*(?:h)?\s*[-–]\s*(\d{1,2})(?::(\d{2}))?\s*h?/);
    if (hours && DAY_PATTERNS.some(([re]) => re.test(n))) {
      const days = DAY_PATTERNS.find(([re]) => re.test(n))![1];
      const open = `${hours[1].padStart(2, '0')}:${hours[2] ?? '00'}`, close = `${hours[3].padStart(2, '0')}:${hours[4] ?? '00'}`;
      for (const d of days) out.push({ category: 'hours', key: d, value: { open, close }, line, confidence: 0.8 });
      continue;
    }
    if (/zatvoreno/.test(n) && DAY_PATTERNS.some(([re]) => re.test(n))) {
      for (const d of DAY_PATTERNS.find(([re]) => re.test(n))![1]) out.push({ category: 'hours', key: d, value: { closed: true }, line, confidence: 0.75 });
      continue;
    }
    const price = line.match(/^(.{2,80}?)\s*[-–:…\.]{1,}\s*((?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?)\s*(din|dinara|rsd|eur|€)?\.?$/i);
    if (price) {
      const minor = parsePriceToMinor(price[2]);
      const currency = /eur|€/i.test(price[3] ?? '') ? 'EUR' : 'RSD';
      if (minor !== null && minor > 0) { out.push({ category: 'service', key: slugify(price[1]), value: { name: price[1].trim(), price_minor: minor, currency }, line, confidence: 0.7 }); continue; }
    }
    const qa = line.match(/^p(itanje)?\s*:\s*(.+?)\s*\|\s*o(dgovor)?\s*:\s*(.+)$/i);
    if (qa) out.push({ category: 'faq', key: slugify(qa[2]).slice(0, 60), value: { q: qa[2], a: qa[4] }, line, confidence: 0.8 });
  }
  return out;
}

const ALLOWED_DOC = new Map([['text/plain', 'txt'], ['text/markdown', 'md'], ['text/csv', 'csv']]);
const MAX_DOC = 2 * 1024 * 1024;

/** Validate an uploaded document; returns quarantine reason or null. Never executes content. */
export function inspectDocument(filename: string, mime: string, buf: Buffer): { status: 'parsed' | 'quarantined' | 'unsupported'; reason?: string; text?: string } {
  if (buf.length === 0) return { status: 'quarantined', reason: 'Prazan fajl.' };
  if (buf.length > MAX_DOC) return { status: 'quarantined', reason: 'Fajl je veći od 2 MB.' };
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  const head = buf.subarray(0, 8).toString('latin1');
  if (head.startsWith('PK\u0003\u0004')) return { status: 'unsupported', reason: 'Arhive i DOCX/XLSX nisu podržani u MVP-u (ZIP format).' };
  if (head.startsWith('%PDF')) return { status: 'unsupported', reason: 'PDF parsiranje nije uključeno u MVP (nema proverene lokalne biblioteke u ovom ciklusu).' };
  if (head.startsWith('MZ') || head.startsWith('\u007fELF')) return { status: 'quarantined', reason: 'Izvršni fajl nije dozvoljen.' };
  if (!ALLOWED_DOC.has(mime) && !['txt', 'md', 'csv'].includes(ext)) return { status: 'unsupported', reason: `Tip "${mime}" nije podržan. Podržano: .txt, .md, .csv` };
  const text = buf.toString('utf8');
  if (text.includes('\u0000') || /[\u0001-\u0008\u000e-\u001f]/.test(text.slice(0, 10000))) return { status: 'quarantined', reason: 'Fajl sadrži binarne/kontrolne znakove.' };
  return { status: 'parsed', text };
}

export async function ingestDocument(db: Db, t: Tenant, filename: string, mime: string, buf: Buffer) {
  const insp = inspectDocument(filename, mime, buf);
  const sha = createHash('sha256').update(buf).digest('hex');
  const key = `${t.businessId}/docs/${sha}`;
  if (insp.status === 'parsed') {
    await mkdir(resolve(config.storageDir, t.businessId, 'docs'), { recursive: true });
    await writeFile(resolve(config.storageDir, key), buf, { mode: 0o600 });
  }
  const doc = (await db.query(`INSERT INTO brain_documents(business_id, filename, mime, size, sha256, storage_key, parse_status, quarantine_reason, extracted_text)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [t.businessId, filename.slice(0, 200), mime.slice(0, 100), buf.length, sha, key, insp.status, insp.reason ?? null, insp.text?.slice(0, 100000) ?? null])).rows[0];
  await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'brain.document.uploaded', subjectType: 'document', subjectId: doc.id, data: { filename, status: insp.status } });
  const proposals = [];
  if (insp.status === 'parsed' && insp.text) {
    for (const c of extractCandidates(insp.text).slice(0, 100)) {
      // Research agent proposes; content is untrusted → facts stay unverified.
      const o = await requestAction(db, t, { actor: { type: 'agent', id: 'research' }, actionType: 'brain.fact.propose', derivedFromUntrusted: true,
        params: { category: c.category, key: c.key, value: c.value, sourceRef: `dokument:${filename}`, confidence: c.confidence, provenance: 'document' },
        rationale: `Izvučeno iz dokumenta "${filename}": "${c.line.slice(0, 120)}"` });
      proposals.push({ status: o.status, summary: o.summary });
    }
  }
  return { documentId: doc.id, status: insp.status, reason: insp.reason, proposals: proposals.length, proposalOutcomes: proposals };
}

export function brainRoutes(app: FastifyInstance) {
  app.get('/api/b/:businessId/brain/facts', async (req) => {
    const t = tenantOf(req);
    const q = parse(z.object({ status: z.enum(['unverified', 'confirmed', 'rejected', 'outdated']).optional(), category: z.enum(FACT_CATEGORIES).optional() }), req.query);
    return withTenant(t, async (db) => (await db.query(
      `SELECT * FROM brain_facts WHERE ($1::text IS NULL OR status = $1) AND ($2::text IS NULL OR category = $2) ORDER BY category, key, created_at DESC`, [q.status ?? null, q.category ?? null])).rows);
  });
  app.post('/api/b/:businessId/brain/facts', async (req) => {
    const t = tenantOf(req);
    const b = parse(factInput.extend({ replace: z.boolean().optional() }), req.body);
    return withTenant(t, async (db) => ({ id: await upsertConfirmedFact(db, t, b, 'owner', b.replace) }));
  });
  app.patch('/api/b/:businessId/brain/facts/:id', async (req) => {
    const t = tenantOf(req);
    const { id } = parse(idParams, req.params);
    const b = parse(z.object({ value: factValue.optional(), status: z.enum(['confirmed', 'rejected', 'outdated']).optional(), replace: z.boolean().optional() }), req.body);
    return withTenant(t, async (db) => {
      const f = (await db.query('SELECT * FROM brain_facts WHERE id = $1', [id])).rows[0];
      if (!f) throw notFound('Činjenica');
      const value = b.value ?? f.value;
      if (b.status === 'confirmed' || (f.status === 'confirmed' && b.value)) {
        if (SINGLE_VALUED.has(f.category)) {
          const other = (await db.query("SELECT id, value FROM brain_facts WHERE category = $1 AND key = $2 AND status = 'confirmed' AND id <> $3", [f.category, f.key, id])).rows[0];
          if (other && JSON.stringify(other.value) !== JSON.stringify(value)) {
            if (!b.replace) throw conflict(`Konflikt: već postoji druga potvrđena vrednost za "${f.category}/${f.key}".`);
            await db.query("UPDATE brain_facts SET status = 'outdated', updated_at = now() WHERE id = $1", [other.id]);
          }
        }
      }
      await db.query(`UPDATE brain_facts SET value = $2, status = coalesce($3, status), confirmed_at = CASE WHEN $3 = 'confirmed' THEN now() ELSE confirmed_at END, updated_at = now() WHERE id = $1`,
        [id, JSON.stringify(value), b.status ?? null]);
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'brain.fact.updated', subjectType: 'fact', subjectId: id, data: { status: b.status, valueChanged: !!b.value } });
      return { ok: true };
    });
  });
  app.delete('/api/b/:businessId/brain/facts/:id', async (req) => {
    const t = tenantOf(req);
    const { id } = parse(idParams, req.params);
    return withTenant(t, async (db) => {
      const r = await db.query('DELETE FROM brain_facts WHERE id = $1 RETURNING category', [id]);
      if (!r.rowCount) throw notFound('Činjenica');
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'brain.fact.deleted', subjectType: 'fact', subjectId: id, data: { category: r.rows[0].category } });
      return { ok: true, deleted: 'Činjenica je trajno obrisana i više se ne koristi u odgovorima ni na sajtu.' };
    });
  });

  app.get('/api/b/:businessId/brain/snapshot', async (req) => withTenant(tenantOf(req), (db) => brainSnapshot(db)));
  app.get('/api/b/:businessId/brain/search', async (req) => {
    const { q } = parse(z.object({ q: z.string().min(1).max(200) }), req.query);
    return withTenant(tenantOf(req), (db) => searchFacts(db, q));
  });

  /** Owner onboarding answers are owner-provided → confirmed. */
  app.post('/api/b/:businessId/brain/onboarding', async (req) => {
    const t = tenantOf(req);
    const b = parse(z.object({
      description: z.string().trim().max(1000).optional(), tagline: z.string().trim().max(160).optional(),
      services: z.array(z.object({ name: z.string().trim().min(1).max(120), price: z.string().max(40).optional(), duration_min: z.number().int().positive().max(1440).optional(), description: z.string().max(500).optional() })).max(50).optional(),
      hours: z.partialRecord(z.enum(DAYS), z.union([z.object({ open: z.string().regex(/^\d{2}:\d{2}$/), close: z.string().regex(/^\d{2}:\d{2}$/) }), z.object({ closed: z.literal(true) })])).optional(),
      address: z.string().trim().max(200).optional(), city: z.string().trim().max(80).optional(), phone: z.string().trim().max(40).optional(), email: z.string().email().optional(),
      primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), tone: z.string().max(200).optional(), style: z.string().max(100).optional(), audience: z.string().max(300).optional(),
      faq: z.array(z.object({ q: z.string().min(3).max(200), a: z.string().min(1).max(1000) })).max(30).optional(),
      policies: z.record(z.string().max(40), z.string().max(1000)).optional(),
    }), req.body);
    return withTenant(t, async (db) => {
      const ids: string[] = [];
      const put = async (category: string, key: string, value: Record<string, unknown>) => ids.push(await upsertConfirmedFact(db, t, { category: category as any, key, value }, 'onboarding', true));
      if (b.description) await put('identity', 'description', { text: b.description });
      if (b.tagline) await put('identity', 'tagline', { text: b.tagline });
      for (const s of b.services ?? []) {
        const minor = s.price ? parsePriceToMinor(s.price) : null;
        await put('service', slugify(s.name), { name: s.name, ...(minor !== null ? { price_minor: minor, currency: 'RSD' } : {}), ...(s.duration_min ? { duration_min: s.duration_min } : {}), ...(s.description ? { description: s.description } : {}) });
      }
      for (const [d, h] of Object.entries(b.hours ?? {})) await put('hours', d, h);
      if (b.address) await put('location', 'address', { text: b.address, city: b.city });
      if (b.phone) await put('contact', 'phone', { text: b.phone });
      if (b.email) await put('contact', 'email', { text: b.email });
      if (b.primaryColor) await put('brand', 'primary_color', { hex: b.primaryColor.toLowerCase() });
      if (b.tone) await put('brand', 'tone', { text: b.tone });
      if (b.style) await put('brand', 'style', { text: b.style });
      if (b.audience) await put('audience', 'primary', { text: b.audience });
      for (const f of b.faq ?? []) await put('faq', slugify(f.q).slice(0, 60), f);
      for (const [k, v] of Object.entries(b.policies ?? {})) await put('policy', slugify(k), { title: k, text: v });
      return { saved: ids.length };
    });
  });

  app.post('/api/b/:businessId/brain/documents', async (req) => {
    const t = tenantOf(req);
    const file = await req.file({ limits: { fileSize: MAX_DOC + 1, files: 1 } });
    if (!file) throw badRequest('Fajl nije poslat.');
    const buf = await file.toBuffer().catch(() => { throw badRequest('Fajl je prevelik (najviše 2 MB).'); });
    return withTenant(t, (db) => ingestDocument(db, t, file.filename, file.mimetype, buf));
  });
  app.get('/api/b/:businessId/brain/documents', async (req) => withTenant(tenantOf(req), async (db) =>
    (await db.query('SELECT id, filename, mime, size, parse_status, quarantine_reason, created_at FROM brain_documents ORDER BY created_at DESC')).rows));
  app.delete('/api/b/:businessId/brain/documents/:id', async (req) => {
    const t = tenantOf(req);
    const { id } = parse(idParams, req.params);
    return withTenant(t, async (db) => {
      const d = (await db.query('DELETE FROM brain_documents WHERE id = $1 RETURNING storage_key, filename', [id])).rows[0];
      if (!d) throw notFound('Dokument');
      const derived = await db.query("DELETE FROM brain_facts WHERE source_ref = $1 AND status <> 'confirmed' RETURNING id", [`dokument:${d.filename}`]);
      await unlink(resolve(config.storageDir, d.storage_key)).catch(() => {});
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'brain.document.deleted', subjectId: id, data: { removedUnconfirmedFacts: derived.rowCount } });
      return { ok: true, removedUnconfirmedFacts: derived.rowCount };
    });
  });

  app.get('/api/b/:businessId/brain/rules', async (req) => withTenant(tenantOf(req), async (db) => (await db.query('SELECT * FROM business_rules ORDER BY created_at')).rows));
  app.post('/api/b/:businessId/brain/rules', async (req) => {
    const t = tenantOf(req);
    const b = parse(z.object({ text: z.string().trim().min(3).max(2000), kind: z.enum(['instruction', 'restriction']).default('instruction') }), req.body);
    return withTenant(t, async (db) => {
      const r = await db.query('INSERT INTO business_rules(business_id, text, kind) VALUES ($1,$2,$3) RETURNING id', [t.businessId, b.text, b.kind]);
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'brain.rule.created', subjectId: r.rows[0].id });
      return r.rows[0];
    });
  });
  app.patch('/api/b/:businessId/brain/rules/:id', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    const b = parse(z.object({ text: z.string().trim().min(3).max(2000).optional(), active: z.boolean().optional() }), req.body);
    return withTenant(t, async (db) => { const r = await db.query('UPDATE business_rules SET text = coalesce($2,text), active = coalesce($3, active) WHERE id = $1', [id, b.text ?? null, b.active ?? null]); if (!r.rowCount) throw notFound('Pravilo'); return { ok: true }; });
  });
  app.delete('/api/b/:businessId/brain/rules/:id', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    return withTenant(t, async (db) => { const r = await db.query('DELETE FROM business_rules WHERE id = $1', [id]); if (!r.rowCount) throw notFound('Pravilo'); return { ok: true }; });
  });

  /** The five knowledge categories, kept separate (doc 10 §1). */
  app.get('/api/b/:businessId/knowledge/overview', async (req) => withTenant(tenantOf(req), async (db) => {
    const b = (await db.query('SELECT industry FROM businesses WHERE id = app_business_id()')).rows[0];
    return {
      industry: (await db.query('SELECT topic, content, source FROM industry_knowledge WHERE industry IN ($1, $2) ORDER BY id', [b.industry, 'general'])).rows,
      business: (await db.query("SELECT status, count(*)::int AS n FROM brain_facts GROUP BY status")).rows,
      customers: (await db.query('SELECT count(*)::int AS n FROM customers')).rows[0].n,
      learning: (await db.query('SELECT status, count(*)::int AS n FROM lessons GROUP BY status')).rows,
      rules: (await db.query('SELECT count(*)::int AS n FROM business_rules WHERE active')).rows[0].n,
    };
  }));
}
