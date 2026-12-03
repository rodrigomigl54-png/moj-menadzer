import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/pool.js';
import { withOwner, withTenant } from '../../db/tenant.js';
import { parse, requireAuth, tenantOf, recentAuth } from '../../lib/http.js';
import { slugify } from '../../lib/text.js';
import { randomToken, encryptSecret } from '../../lib/crypto.js';
import { AGENTS } from '../agents/definitions.js';
import { CONNECTORS } from '../connectors/catalog.js';
import { audit } from '../audit.js';
import { AppError, forbidden } from '../../lib/errors.js';

export const BUSINESS_MODES = ['service', 'physical_retail', 'digital_products', 'hospitality', 'professional', 'custom'] as const;
export const INDUSTRIES = ['beauty', 'restaurant', 'repair', 'agency', 'professional', 'retail_fashion', 'retail_electronics', 'retail_cosmetics', 'retail_furniture', 'retail_general', 'digital_education', 'digital_resources', 'hotel', 'general'] as const;

const createSchema = z.object({
  name: z.string().trim().min(2).max(160),
  modes: z.array(z.enum(BUSINESS_MODES)).min(1).max(4),
  industry: z.enum(INDUSTRIES),
  region: z.object({ country: z.string().length(2).default('RS'), currency: z.string().length(3).default('RSD'), locale: z.string().default('sr-Latn-RS'),
    timeZone: z.string().default('Europe/Belgrade'), script: z.enum(['latin', 'cyrillic']).default('latin') }).partial().default({}),
});

/** Initialise a new tenant: agents, built-in website integration, simulators, safe default rules. */
export async function initBusiness(db: Db, businessId: string) {
  for (const a of AGENTS) {
    await db.query('INSERT INTO agent_settings(business_id, agent_key, enabled, autonomy) VALUES ($1,$2,true,$3) ON CONFLICT DO NOTHING', [businessId, a.key, a.defaultAutonomy]);
  }
  for (const c of CONNECTORS.filter((x) => x.status !== 'documented_only')) {
    await db.query(`INSERT INTO integrations(business_id, connector_key, mode, enabled, status, secret_enc) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
      [businessId, c.key, c.status === 'local' ? 'local' : 'simulator', true, c.status === 'local' ? 'active_local' : 'connected_simulated', encryptSecret(randomToken(32))]);
  }
  const rules: [string, string | null, string, string, object, string][] = [
    ['global', null, 'message.send', 'allow', { maxPerDay: 50 }, 'Podrazumevano: najviše 50 automatskih poruka dnevno po pošiljaocu.'],
    ['global', null, 'message.campaign_send', 'require_approval', { maxPerDay: 2 }, 'Grupno slanje: najviše 2 kampanje dnevno, uvek uz odobrenje.'],
    ['global', null, 'ads.budget.change', 'deny', {}, 'AI nikada ne menja budžete oglasa.'],
  ];
  for (const [st, sk, at, ef, lim, note] of rules)
    await db.query('INSERT INTO permission_rules(business_id, scope_type, scope_key, action_type, effect, limits, note) VALUES ($1,$2,$3,$4,$5,$6,$7)', [businessId, st, sk, at, ef, JSON.stringify(lim), note]);
  await db.query('INSERT INTO shipping_zones(business_id, name, countries) VALUES ($1, $2, $3)', [businessId, 'Srbija', ['RS']]);
  const zone = (await db.query('SELECT id FROM shipping_zones WHERE business_id = $1 LIMIT 1', [businessId])).rows[0].id;
  await db.query(`INSERT INTO shipping_rates(business_id, zone_id, name, kind, amount_minor, threshold_minor) VALUES
    ($1,$2,'Kurirska dostava','flat',45000,NULL), ($1,$2,'Besplatna dostava preko 8.000 RSD','free_over',0,800000), ($1,$2,'Lično preuzimanje','pickup',0,NULL)`, [businessId, zone]);
}

export async function createBusiness(ownerId: string, input: z.input<typeof createSchema>) {
  const b = parse(createSchema, input);
  return withOwner(ownerId, async (db) => {
    const base = slugify(b.name).slice(0, 50);
    let slug = base;
    for (let i = 2; (await db.query('SELECT 1 FROM businesses WHERE slug = $1', [slug])).rowCount; i++) slug = `${base}-${i}`;
    // businesses RLS: rows visible by owner_id; slug uniqueness across owners is enforced by the unique index (retry on conflict).
    let row;
    try {
      row = (await db.query(`INSERT INTO businesses(owner_id, name, slug, modes, industry, region, settings) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, name, slug`,
        [ownerId, b.name, slug, b.modes, b.industry, JSON.stringify({ country: 'RS', currency: 'RSD', locale: 'sr-Latn-RS', timeZone: 'Europe/Belgrade', script: 'latin', ...b.region }),
         JSON.stringify({ quietHours: { start: 21, end: 9 }, aiMode: 'deterministic' })])).rows[0];
    } catch (e: any) {
      if (e.code === '23505') { slug = `${base}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`;
        row = (await db.query(`INSERT INTO businesses(owner_id, name, slug, modes, industry, region, settings) VALUES ($1,$2,$3,$4,$5,'{}','{}') RETURNING id, name, slug`, [ownerId, b.name, slug, b.modes, b.industry])).rows[0];
      } else throw e;
    }
    await db.query("SELECT set_config('app.business_id', $1, true)", [row.id]);
    await initBusiness(db, row.id);
    await audit(db, { businessId: row.id, ownerId, actorType: 'owner', actorId: ownerId, eventType: 'business.created', subjectType: 'business', subjectId: row.id, data: { name: b.name } });
    return row;
  });
}

export function businessRoutes(app: FastifyInstance) {
  app.get('/api/businesses', async (req) => {
    const a = requireAuth(req);
    return withOwner(a.ownerId, async (db) => (await db.query('SELECT id, name, slug, modes, industry, emergency_stop, created_at FROM businesses WHERE owner_id = $1 ORDER BY created_at', [a.ownerId])).rows);
  });
  app.post('/api/businesses', async (req) => {
    const a = requireAuth(req);
    return createBusiness(a.ownerId, req.body as any);
  });
  app.get('/api/b/:businessId', async (req) => {
    const t = tenantOf(req);
    return withTenant(t, async (db) => (await db.query('SELECT id, name, slug, modes, industry, region, settings, emergency_stop, emergency_stop_at, created_at FROM businesses WHERE id = $1', [t.businessId])).rows[0]);
  });
  app.patch('/api/b/:businessId', async (req) => {
    const t = tenantOf(req);
    const b = parse(z.object({ name: z.string().trim().min(2).max(160).optional(), modes: z.array(z.enum(BUSINESS_MODES)).min(1).max(4).optional(), industry: z.enum(INDUSTRIES).optional(),
      quietHours: z.object({ start: z.number().int().min(0).max(23), end: z.number().int().min(0).max(23) }).optional(),
      script: z.enum(['latin', 'cyrillic']).optional() }), req.body);
    return withTenant(t, async (db) => {
      await db.query(`UPDATE businesses SET name = coalesce($2, name), modes = coalesce($3, modes), industry = coalesce($4, industry),
        settings = CASE WHEN $5::jsonb IS NULL THEN settings ELSE jsonb_set(settings, '{quietHours}', $5::jsonb) END,
        region = CASE WHEN $6::text IS NULL THEN region ELSE jsonb_set(region, '{script}', to_jsonb($6::text)) END WHERE id = $1`,
        [t.businessId, b.name ?? null, b.modes ?? null, b.industry ?? null, b.quietHours ? JSON.stringify(b.quietHours) : null, b.script ?? null]);
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'business.updated', data: b });
      return { ok: true };
    });
  });

  /** Global emergency stop. Engaging is always allowed; resuming requires recent re-authentication. */
  app.post('/api/b/:businessId/emergency-stop', async (req) => {
    const t = tenantOf(req);
    const { active } = parse(z.object({ active: z.boolean() }), req.body);
    if (!active && !recentAuth(req)) throw new AppError(403, 'reauth_required', 'Za nastavak rada potvrdite lozinku.');
    return withTenant(t, async (db) => {
      await db.query('UPDATE businesses SET emergency_stop = $2, emergency_stop_at = CASE WHEN $2 THEN now() ELSE emergency_stop_at END WHERE id = $1', [t.businessId, active]);
      let cancelled = 0;
      if (active) {
        cancelled = (await db.query("UPDATE jobs SET status = 'cancelled', last_error = 'emergency_stop' WHERE status IN ('queued') RETURNING id")).rowCount ?? 0;
        await db.query("UPDATE messages SET delivery_status = 'blocked', error = 'Hitno zaustavljanje' WHERE delivery_status = 'queued'");
        await db.query("INSERT INTO tasks(business_id, kind, title, detail, severity) VALUES ($1,'incident','Hitno zaustavljanje aktivirano',$2,'critical')",
          [t.businessId, `Svi agenti, automatizacije i spoljne radnje su blokirani. Otkazano poslova u redu: ${cancelled}.`]);
      }
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: active ? 'emergency_stop.engaged' : 'emergency_stop.released', data: { cancelledJobs: cancelled } });
      return { active, cancelledJobs: cancelled };
    });
  });

  /** Export all tenant data as JSON (data portability). */
  app.get('/api/b/:businessId/export', async (req, reply) => {
    const t = tenantOf(req);
    const data = await withTenant(t, async (db) => {
      const out: Record<string, unknown[]> = {};
      for (const tbl of ['businesses', 'brain_facts', 'business_rules', 'customers', 'consents', 'conversations', 'messages', 'products', 'orders', 'order_lines', 'sites', 'automations', 'lessons', 'campaigns', 'social_posts'])
        out[tbl] = (await db.query(tbl === 'businesses' ? 'SELECT * FROM businesses WHERE id = $1' : `SELECT * FROM ${tbl}`, tbl === 'businesses' ? [t.businessId] : [])).rows;
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'data.exported' });
      return out;
    });
    reply.header('content-disposition', 'attachment; filename="moj-menadzer-izvoz.json"');
    return data;
  });

  app.delete('/api/b/:businessId', async (req) => {
    const t = tenantOf(req);
    if (!recentAuth(req)) throw new AppError(403, 'reauth_required', 'Za brisanje biznisa potvrdite lozinku.');
    const { confirmName } = parse(z.object({ confirmName: z.string() }), req.body);
    return withTenant(t, async (db) => {
      const b = (await db.query('SELECT name FROM businesses WHERE id = $1', [t.businessId])).rows[0];
      if (b.name !== confirmName) throw forbidden('Naziv za potvrdu se ne poklapa.');
      await audit(db, { businessId: null, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'business.deleted', subjectId: t.businessId });
      await db.query('DELETE FROM businesses WHERE id = $1', [t.businessId]);
      return { ok: true };
    });
  });
}
