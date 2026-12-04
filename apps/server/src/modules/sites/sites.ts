import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Db } from '../../db/pool.js';
import { withTenant } from '../../db/tenant.js';
import { parse, tenantOf, idParams } from '../../lib/http.js';
import { notFound, badRequest, conflict } from '../../lib/errors.js';
import { slugify, escapeHtml } from '../../lib/text.js';
import { sha256, randomToken } from '../../lib/crypto.js';
import { config } from '../../config.js';
import { audit } from '../audit.js';
import { registerExecutor, requestAction, type Tenant } from '../policy/gateway.js';
import { brainSnapshot } from '../brain/brain.js';
import { siteDocSchema, type SiteDoc, type Section } from './schema.js';
import { DIRECTIONS } from './design.js';
import { generateProposals } from './generator.js';
import { renderPage, renderCheckoutMain, type RenderCtx, type RenderProduct } from './render.js';
import { parseInstruction, applyOps, notAppliedMessage, type PatchOp } from './editor.js';
import { qualityCheck } from './quality.js';

export async function loadProducts(db: Db): Promise<RenderProduct[]> {
  return (await db.query(`SELECT p.id, p.name, p.slug, p.kind, p.description, p.price_minor, p.currency, p.image_media_id, p.category_id,
    CASE WHEN p.kind = 'physical' AND p.track_inventory THEN coalesce(i.on_hand - i.reserved, 0) END AS available
    FROM products p LEFT JOIN inventory_levels i ON i.product_id = p.id WHERE p.status = 'active' ORDER BY p.created_at`)).rows.map((r) => ({ ...r, price_minor: Number(r.price_minor) }));
}

export async function renderSiteHtml(db: Db, site: any, doc: SiteDoc, pageSlug: string, mode: RenderCtx['mode'], base: string, versionLabel?: string) {
  const ctx: RenderCtx = { mode, base, origin: config.sitesOrigin, brain: await brainSnapshot(db), products: await loadProducts(db), chatEnabled: site?.chat_enabled ?? doc.features.chat,
    voiceEnabled: site?.voice_enabled ?? false, slug: site?.slug, apiBase: site ? `/s/${site.slug}/api` : undefined, versionLabel };
  if (pageSlug === 'korpa' && doc.features.cart) return renderPage(doc, pageSlug, ctx, renderCheckoutMain(doc));
  return renderPage(doc, pageSlug, ctx);
}

/** Fill a newly added section with confirmed Brain content where available. */
async function filler(db: Db) {
  const s = await brainSnapshot(db);
  return (sec: Section): Section => {
    if (sec.type === 'faq' && s.faq.length) sec.props.items = s.faq.map((f: any) => ({ title: f.q, text: f.a, factId: f.factId }));
    if (sec.type === 'services' && s.services.length) sec.props.items = s.services.map((x: any) => ({ title: x.name, text: x.description, priceMinor: x.price_minor, currency: x.currency, factId: x.factId }));
    if (sec.type === 'about' && s.description) { sec.props.body = s.description; }
    if (sec.type === 'values') sec.props.items = [{ title: 'Brz odgovor', text: 'Pišite nam kroz chat ili formu.' }];
    return sec;
  };
}

async function newVersion(db: Db, t: Tenant, siteId: string, doc: SiteDoc, createdBy: string, summary: string, parentId: string | null) {
  const n = (await db.query('SELECT coalesce(max(number), 0) + 1 AS n FROM site_versions WHERE site_id = $1', [siteId])).rows[0].n;
  const q = await qualityCheck(db, doc);
  const v = (await db.query('INSERT INTO site_versions(business_id, site_id, number, document, parent_id, created_by, change_summary, quality) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
    [t.businessId, siteId, n, JSON.stringify(doc), parentId, createdBy, summary.slice(0, 500), JSON.stringify(q)])).rows[0];
  await db.query('UPDATE sites SET draft_version_id = $2 WHERE id = $1', [siteId, v.id]);
  return { versionId: v.id as string, number: n as number, quality: q };
}
async function draftOf(db: Db, siteId: string) {
  const s = (await db.query('SELECT s.*, v.document, v.number FROM sites s JOIN site_versions v ON v.id = s.draft_version_id WHERE s.id = $1', [siteId])).rows[0];
  if (!s) throw notFound('Sajt');
  return s;
}

registerExecutor('site.draft.create', {
  schema: z.object({ name: z.string().trim().min(2).max(120), slug: z.string().max(60).optional(), proposalId: z.string().uuid().optional(), document: siteDocSchema.optional() }),
  async execute(db, t, p, actor) {
    let doc = p.document; let siteType: string;
    if (p.proposalId) {
      const pr = (await db.query('SELECT document, site_type FROM site_proposals WHERE id = $1', [p.proposalId])).rows[0];
      if (!pr) throw notFound('Predlog');
      doc = siteDocSchema.parse(pr.document); siteType = pr.site_type;
    } else if (!doc) throw badRequest('Potreban je predlog ili dokument sajta.');
    siteType = doc!.siteType;
    const base = slugify(p.slug || p.name).slice(0, 50) || 'sajt';
    let slug = base; for (let i = 2; (await db.query('SELECT 1 FROM sites WHERE slug = $1', [slug])).rowCount || (await db.query('SELECT 1 FROM sys_site_by_slug($1)', [slug])).rowCount; i++) slug = `${base}-${i}`;
    const site = (await db.query('INSERT INTO sites(business_id, name, slug, site_type, chat_enabled) VALUES ($1,$2,$3,$4,$5) RETURNING id, slug', [t.businessId, p.name, slug, siteType, doc!.features.chat])).rows[0];
    const v = await newVersion(db, t, site.id, doc!, `${actor.type}:${actor.id}`, 'Prva verzija (iz predloga)', null);
    return { verified: true, summary: `Kreiran nacrt sajta „${p.name}” (/${slug}). Kvalitet: ${v.quality.score}/100.`, data: { siteId: site.id, slug, versionId: v.versionId } };
  },
});

const opSchema = z.array(z.record(z.string(), z.unknown())).min(1).max(30);
registerExecutor('site.patch', {
  schema: z.object({ siteId: z.string().uuid(), ops: opSchema, summary: z.string().max(500) }),
  async execute(db, t, p, actor) {
    const s = await draftOf(db, p.siteId);
    let doc: SiteDoc;
    try { doc = applyOps(siteDocSchema.parse(s.document), p.ops as PatchOp[], await filler(db)); } catch (e) { throw badRequest((e as Error).message); }
    const v = await newVersion(db, t, p.siteId, doc, `${actor.type}:${actor.id}`, p.summary, s.draft_version_id);
    return { verified: true, summary: `Nova verzija v${v.number}: ${p.summary}`, data: { versionId: v.versionId, number: v.number, quality: v.quality } };
  },
});

registerExecutor('site.rollback', {
  schema: z.object({ siteId: z.string().uuid(), versionId: z.string().uuid() }),
  async execute(db, t, p, actor) {
    const old = (await db.query('SELECT document, number FROM site_versions WHERE id = $1 AND site_id = $2', [p.versionId, p.siteId])).rows[0];
    if (!old) throw notFound('Verzija');
    const s = await draftOf(db, p.siteId);
    const v = await newVersion(db, t, p.siteId, siteDocSchema.parse(old.document), `${actor.type}:${actor.id}`, `Vraćeno na v${old.number}`, s.draft_version_id);
    return { verified: true, summary: `Nacrt vraćen na sadržaj verzije v${old.number} (sačuvano kao nova verzija v${v.number}; istorija je netaknuta).`, data: { versionId: v.versionId } };
  },
});

registerExecutor('site.publish', {
  schema: z.object({ siteId: z.string().uuid(), versionId: z.string().uuid().optional() }),
  async precheck(db, _t, p) {
    const s = (await db.query('SELECT draft_version_id FROM sites WHERE id = $1', [p.siteId])).rows[0];
    if (!s) return { deny: [{ code: 'site_missing', message: 'Sajt ne postoji.' }] };
    const v = (await db.query('SELECT document FROM site_versions WHERE id = $1 AND site_id = $2', [p.versionId ?? s.draft_version_id, p.siteId])).rows[0];
    if (!v) return { deny: [{ code: 'version_missing', message: 'Verzija ne postoji.' }] };
    const q = await qualityCheck(db, siteDocSchema.parse(v.document));
    const errors = q.issues.filter((i) => i.severity === 'error');
    return errors.length ? { deny: errors.map((i) => ({ code: `quality_${i.code}`, message: i.message })) } : {};
  },
  async execute(db, t, p) {
    const site = (await db.query('SELECT * FROM sites WHERE id = $1', [p.siteId])).rows[0];
    const versionId = p.versionId ?? site.draft_version_id;
    const v = (await db.query('SELECT document, number FROM site_versions WHERE id = $1', [versionId])).rows[0];
    const doc = siteDocSchema.parse(v.document);
    const log: string[] = [];
    for (const page of doc.pages) {
      const html = await renderSiteHtml(db, site, doc, page.slug, 'published', `/s/${site.slug}/`);
      if (!html || !html.includes(escapeHtml(doc.meta.businessName))) throw new Error(`Provera renderovanja nije uspela za stranicu ${page.slug || 'početna'}.`);
      log.push(`render ok: /${page.slug} (${html.length} B, sha256 ${sha256(html).slice(0, 12)})`);
    }
    await db.query('UPDATE sites SET published_version_id = $2 WHERE id = $1', [p.siteId, versionId]);
    await db.query("INSERT INTO deployments(business_id, site_id, version_id, target, status, log) VALUES ($1,$2,$3,'local_simulated','succeeded',$4)", [t.businessId, p.siteId, versionId, JSON.stringify(log)]);
    const check = (await db.query('SELECT published_version_id FROM sites WHERE id = $1', [p.siteId])).rows[0];
    return { verified: check.published_version_id === versionId, summary: `Sajt v${v.number} objavljen LOKALNO (simulacija): ${config.sitesOrigin}/s/${site.slug}/ — nije javno dostupan na internetu.`, data: { url: `${config.sitesOrigin}/s/${site.slug}/` } };
  },
});

const MEDIA_SIG: [string, (b: Buffer) => boolean][] = [
  ['image/png', (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/webp', (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
];

export async function createProposals(db: Db, t: Tenant, siteType: SiteDoc['siteType']) {
  const snap = await brainSnapshot(db);
  const batch = (await db.query('SELECT gen_random_uuid() AS id')).rows[0].id;
  const out = [];
  for (const pr of generateProposals(snap, siteType)) {
    const q = await qualityCheck(db, pr.document);
    const r = (await db.query('INSERT INTO site_proposals(business_id, batch_id, site_type, direction_key, document, rationale, recommended) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
      [t.businessId, batch, siteType, pr.direction.key, JSON.stringify(pr.document), pr.rationale, pr.recommended])).rows[0];
    out.push({ id: r.id, direction: pr.direction.key, directionSr: pr.direction.sr, rationale: pr.rationale, recommended: pr.recommended, quality: q, pages: pr.document.pages.map((p) => ({ slug: p.slug, title: p.title, sections: p.sections.map((s) => s.type) })) });
  }
  await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'agent', actorId: 'website_builder', eventType: 'site.proposals.generated', data: { batch, siteType, facts: snap.facts.length } });
  return { batchId: batch as string, proposals: out, basedOnFacts: snap.facts.length, note: snap.facts.length < 3 ? 'Business Brain ima malo potvrđenih podataka — predlozi su opšti. Dopunite podatke za bolji rezultat.' : undefined };
}

export function siteRoutes(app: FastifyInstance) {
  const agent = { type: 'agent' as const, id: 'website_builder' };
  app.get('/api/site-directions', async () => DIRECTIONS.map(({ key, sr, description, mode, fits }) => ({ key, sr, description, mode, fits })));
  app.post('/api/b/:businessId/sites/proposals', async (req) => {
    const t = tenantOf(req);
    const b = parse(z.object({ siteType: z.enum(['service', 'physical_store', 'digital_store']) }), req.body);
    return withTenant(t, (db) => createProposals(db, t, b.siteType));
  });
  app.get('/api/b/:businessId/sites/proposals/:id/render', async (req, reply) => {
    const { id } = parse(idParams, req.params); const { page } = parse(z.object({ page: z.string().max(40).default('') }), req.query);
    const html = await withTenant(tenantOf(req), async (db) => {
      const pr = (await db.query('SELECT document FROM site_proposals WHERE id = $1', [id])).rows[0];
      if (!pr) throw notFound('Predlog');
      return renderSiteHtml(db, null, siteDocSchema.parse(pr.document), page, 'proposal', '#');
    });
    if (!html) throw notFound('Stranica');
    reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox").type('text/html');
    return html;
  });
  app.get('/api/b/:businessId/sites', async (req) => withTenant(tenantOf(req), async (db) => (await db.query(
    `SELECT s.id, s.name, s.slug, s.site_type, s.draft_version_id, s.published_version_id, s.voice_enabled, s.chat_enabled, s.preview_token, s.created_at, d.number AS draft_number, p.number AS published_number, d.quality
     FROM sites s LEFT JOIN site_versions d ON d.id = s.draft_version_id LEFT JOIN site_versions p ON p.id = s.published_version_id ORDER BY s.created_at`)).rows
    .map((s) => ({ ...s, previewUrl: `${config.sitesOrigin}/p/${s.preview_token}/`, publishedUrl: s.published_version_id ? `${config.sitesOrigin}/s/${s.slug}/` : null }))));
  app.post('/api/b/:businessId/sites', async (req) => {
    const t = tenantOf(req);
    const b = parse(z.object({ proposalId: z.string().uuid(), name: z.string().min(2).max(120), slug: z.string().max(60).optional() }), req.body);
    return withTenant(t, (db) => requestAction(db, t, { actor: { type: 'owner', id: t.ownerId! }, actionType: 'site.draft.create', params: b }));
  });
  app.get('/api/b/:businessId/sites/:id', async (req) => {
    const { id } = parse(idParams, req.params);
    return withTenant(tenantOf(req), async (db) => {
      const s = await draftOf(db, id);
      return { ...s, previewUrl: `${config.sitesOrigin}/p/${s.preview_token}/`, publishedUrl: s.published_version_id ? `${config.sitesOrigin}/s/${s.slug}/` : null,
        versions: (await db.query('SELECT id, number, created_by, change_summary, quality, created_at FROM site_versions WHERE site_id = $1 ORDER BY number DESC', [id])).rows,
        deployments: (await db.query('SELECT id, version_id, target, status, log, created_at FROM deployments WHERE site_id = $1 ORDER BY created_at DESC', [id])).rows,
        quality: await qualityCheck(db, siteDocSchema.parse(s.document)) };
    });
  });
  app.get('/api/b/:businessId/sites/:id/render', async (req, reply) => {
    const { id } = parse(idParams, req.params);
    const q = parse(z.object({ page: z.string().max(40).default(''), version: z.string().uuid().optional() }), req.query);
    const html = await withTenant(tenantOf(req), async (db) => {
      const s = await draftOf(db, id);
      const v = q.version ? (await db.query('SELECT document, number FROM site_versions WHERE id = $1 AND site_id = $2', [q.version, id])).rows[0] : { document: s.document, number: s.number };
      if (!v) throw notFound('Verzija');
      return renderSiteHtml(db, s, siteDocSchema.parse(v.document), q.page, 'proposal', '#', `v${v.number}`);
    });
    if (!html) throw notFound('Stranica');
    reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox").type('text/html');
    return html;
  });
  /** Conversational editing: Serbian instruction → patch ops → new immutable version. */
  app.post('/api/b/:businessId/sites/:id/edit', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    const b = parse(z.object({ instruction: z.string().trim().min(2).max(1000), pageId: z.string().max(40).default('home'), dryRun: z.boolean().default(false) }), req.body);
    return withTenant(t, async (db) => {
      const s = await draftOf(db, id);
      const products = (await db.query("SELECT id, name FROM products WHERE status = 'active'")).rows as { id: string; name: string }[];
      const parsed = parseInstruction(siteDocSchema.parse(s.document), b.instruction, b.pageId, { products });
      // Only fully understood instructions are applied; nothing is applied from a half-understood multi-step instruction.
      if (!parsed.safe || !parsed.ops.length || b.dryRun) return { applied: false, ...parsed, message: notAppliedMessage(parsed) };
      const outcome = await requestAction(db, t, { actor: agent, actionType: 'site.patch', params: { siteId: id, ops: parsed.ops, summary: parsed.explanation.join(' ') }, rationale: `Vlasnik: „${b.instruction.slice(0, 200)}”` });
      return { applied: outcome.status === 'succeeded', outcome, ...parsed };
    });
  });
  app.post('/api/b/:businessId/sites/:id/patch', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    const b = parse(z.object({ ops: opSchema, summary: z.string().min(2).max(500) }), req.body);
    return withTenant(t, (db) => requestAction(db, t, { actor: { type: 'owner', id: t.ownerId! }, actionType: 'site.patch', params: { siteId: id, ...b } }));
  });
  app.post('/api/b/:businessId/sites/:id/rollback', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params); const b = parse(z.object({ versionId: z.string().uuid() }), req.body);
    return withTenant(t, (db) => requestAction(db, t, { actor: { type: 'owner', id: t.ownerId! }, actionType: 'site.rollback', params: { siteId: id, versionId: b.versionId } }));
  });
  app.post('/api/b/:businessId/sites/:id/publish', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params); const b = parse(z.object({ versionId: z.string().uuid().optional(), viaAgent: z.boolean().default(false) }), req.body ?? {});
    return withTenant(t, (db) => requestAction(db, t, { actor: b.viaAgent ? agent : { type: 'owner', id: t.ownerId! }, actionType: 'site.publish', params: { siteId: id, versionId: b.versionId },
      rationale: b.viaAgent ? 'Website Builder agent predlaže objavu nacrta.' : undefined }));
  });
  app.post('/api/b/:businessId/sites/:id/unpublish', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    return withTenant(t, async (db) => {
      const r = await db.query('UPDATE sites SET published_version_id = NULL WHERE id = $1', [id]); if (!r.rowCount) throw notFound('Sajt');
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'site.unpublished', subjectId: id });
      return { ok: true };
    });
  });
  app.patch('/api/b/:businessId/sites/:id', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    const b = parse(z.object({ voiceEnabled: z.boolean().optional(), chatEnabled: z.boolean().optional(), regeneratePreviewToken: z.boolean().optional() }), req.body);
    return withTenant(t, async (db) => {
      const r = await db.query(`UPDATE sites SET voice_enabled = coalesce($2, voice_enabled), chat_enabled = coalesce($3, chat_enabled),
        preview_token = CASE WHEN $4 THEN encode(gen_random_bytes(18), 'hex') ELSE preview_token END WHERE id = $1`, [id, b.voiceEnabled ?? null, b.chatEnabled ?? null, !!b.regeneratePreviewToken]);
      if (!r.rowCount) throw notFound('Sajt');
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'site.settings', subjectId: id, data: b });
      return { ok: true };
    });
  });

  // ── media library (owner-provided images only; validated by magic bytes) ──
  app.post('/api/b/:businessId/media', async (req) => {
    const t = tenantOf(req);
    const file = await req.file({ limits: { fileSize: 5 * 1024 * 1024 + 1, files: 1 } });
    if (!file) throw badRequest('Fajl nije poslat.');
    const buf = await file.toBuffer().catch(() => { throw badRequest('Slika je prevelika (najviše 5 MB).'); });
    const mime = MEDIA_SIG.find(([, f]) => f(buf))?.[0];
    if (!mime) throw badRequest('Dozvoljene su samo PNG, JPEG i WebP slike (provera sadržaja fajla).');
    const alt = String((file.fields as any)?.alt?.value ?? '').slice(0, 160);
    return withTenant(t, async (db) => {
      const hash = sha256(buf); const key = `${t.businessId}/media/${hash}`;
      await mkdir(resolve(config.storageDir, t.businessId, 'media'), { recursive: true });
      await writeFile(resolve(config.storageDir, key), buf, { mode: 0o600 });
      const r = (await db.query('INSERT INTO media_assets(business_id, filename, mime, size, sha256, storage_key, alt_text) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
        [t.businessId, file.filename.slice(0, 200), mime, buf.length, hash, key, alt])).rows[0];
      return { id: r.id, mime, size: buf.length };
    });
  });
  app.get('/api/b/:businessId/media', async (req) => withTenant(tenantOf(req), async (db) => (await db.query('SELECT id, filename, mime, size, alt_text, licence, created_at FROM media_assets ORDER BY created_at DESC')).rows));
}
