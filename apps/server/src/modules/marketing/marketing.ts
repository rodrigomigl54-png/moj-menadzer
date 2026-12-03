import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withTenant } from '../../db/tenant.js';
import { parse, tenantOf, idParams } from '../../lib/http.js';
import { notFound } from '../../lib/errors.js';
import { randomToken } from '../../lib/crypto.js';
import { registerExecutor, requestAction } from '../policy/gateway.js';
import { seedFrom } from '../sites/design.js';
import { brainSnapshot } from '../brain/brain.js';

const CHANNELS = ['email', 'instagram', 'facebook', 'tiktok', 'whatsapp'] as const;
registerExecutor('campaign.plan', {
  schema: z.object({ name: z.string().trim().min(2).max(120), goal: z.string().trim().min(3).max(300), channel: z.enum(CHANNELS), audience: z.string().max(300).default(''), content: z.string().max(2000).default(''), budgetMinor: z.number().int().min(0).default(0) }),
  async execute(db, t, p) {
    const r = await db.query("INSERT INTO campaigns(business_id, name, goal, channel, audience, content, budget_minor, status) VALUES ($1,$2,$3,$4,$5,$6,$7,'planned') RETURNING id",
      [t.businessId, p.name, p.goal, p.channel, p.audience, p.content, p.budgetMinor]);
    return { verified: true, summary: `Plan kampanje „${p.name}” (${p.channel}) sačuvan. Ništa nije pokrenuto niti plaćeno.`, data: { campaignId: r.rows[0].id } };
  },
});
/** Deterministic synthetic A/B outcome for a simulated campaign (never real data). Unsigned shifts: seedFrom returns uint32. */
export function simulatedOutcomes(campaignId: string) {
  const seed = seedFrom(campaignId);
  const nA = 120 + (seed % 80), nB = 120 + ((seed >>> 8) % 80);
  return { nA, nB, sA: Math.round(nA * (0.05 + (seed % 7) / 100)), sB: Math.round(nB * (0.05 + ((seed >>> 4) % 9) / 100)) };
}
registerExecutor('campaign.launch', {
  schema: z.object({ campaignId: z.string().uuid() }),
  async precheck(db, _t, p) {
    const c = (await db.query('SELECT budget_minor, status FROM campaigns WHERE id = $1', [p.campaignId])).rows[0];
    if (!c) return { deny: [{ code: 'campaign_missing', message: 'Kampanja ne postoji.' }] };
    if (Number(c.budget_minor) > 0) return { deny: [{ code: 'no_spend_mvp', message: 'MVP ne troši novac: kampanje sa budžetom se ne pokreću (ni simulirano).' }] };
    if (c.status !== 'planned') return { deny: [{ code: 'campaign_state', message: 'Kampanja nije u stanju „planirana”.' }] };
    return {};
  },
  async execute(db, t, p) {
    // SIMULATION: deterministic synthetic A/B outcomes, flagged simulated=true everywhere.
    const c = (await db.query('SELECT name FROM campaigns WHERE id = $1', [p.campaignId])).rows[0];
    const { sA, nA, sB, nB } = simulatedOutcomes(p.campaignId);
    for (const [v, s, n] of [['A', sA, nA], ['B', sB, nB]] as const)
      await db.query("INSERT INTO outcome_records(business_id, subject_type, subject_id, metric, successes, trials, period, context, simulated) VALUES ($1,'campaign_variant',$2,'click',$3,$4,$5,$6,true)",
        [t.businessId, v, s, n, new Date().toISOString().slice(0, 10), JSON.stringify({ campaignId: p.campaignId })]);
    await db.query("UPDATE campaigns SET status = 'completed_simulated' WHERE id = $1", [p.campaignId]);
    return { verified: true, summary: `Kampanja „${c.name}” je SIMULIRANA (nijedna stvarna poruka/oglas). Sintetički rezultati: A ${sA}/${nA}, B ${sB}/${nB}.` };
  },
});
registerExecutor('social.post.draft', {
  schema: z.object({ platform: z.enum(['instagram', 'facebook', 'tiktok']), content: z.string().trim().min(1).max(2200) }),
  async execute(db, t, p, actor) {
    const r = await db.query("INSERT INTO social_posts(business_id, platform, content, status, created_by) VALUES ($1,$2,$3,'draft',$4) RETURNING id", [t.businessId, p.platform, p.content, `${actor.type}:${actor.id}`]);
    return { verified: true, summary: `Nacrt objave za ${p.platform} sačuvan.`, data: { postId: r.rows[0].id } };
  },
});
registerExecutor('social.post.publish', {
  schema: z.object({ postId: z.string().uuid(), platform: z.enum(['instagram', 'facebook', 'tiktok']) }),
  async execute(db, _t, p) {
    const r = await db.query("UPDATE social_posts SET status = 'published_simulated', external_id = $2 WHERE id = $1 AND status IN ('draft','pending_approval') RETURNING id", [p.postId, `sim_${p.platform}_${randomToken(6)}`]);
    if (!r.rowCount) throw notFound('Objava');
    return { verified: true, summary: `Objava „objavljena” u SIMULATORU ${p.platform} — ništa nije stvarno objavljeno.` };
  },
});

/** Deterministic draft text from confirmed facts (no language model). */
async function draftPost(db: any, topic: string) {
  const s = await brainSnapshot(db);
  const svc = s.services[0]?.name;
  return `${s.name}${s.address?.city ? ` · ${s.address.city}` : ''}\n\n${topic}${svc ? `\n\nIz ponude: ${svc}` : ''}${s.phone ? `\n📞 ${s.phone}` : ''}`.slice(0, 2200);
}

export function marketingRoutes(app: FastifyInstance) {
  app.get('/api/b/:businessId/marketing', async (req) => withTenant(tenantOf(req), async (db) => ({
    campaigns: (await db.query('SELECT * FROM campaigns ORDER BY created_at DESC')).rows,
    posts: (await db.query('SELECT * FROM social_posts ORDER BY created_at DESC')).rows,
    notice: 'Marketing agent nikada ne troši novac i ne pokreće stvarne oglase. Svi rezultati su simulirani dok se ne povežu stvarni nalozi (uz vaše odobrenje).' })));
  app.post('/api/b/:businessId/marketing/campaigns', async (req) => {
    const t = tenantOf(req);
    const b = parse(z.object({ name: z.string().min(2).max(120), goal: z.string().min(3).max(300), channel: z.enum(CHANNELS), audience: z.string().max(300).default(''), content: z.string().max(2000).default(''), budgetMinor: z.number().int().min(0).default(0) }), req.body);
    return withTenant(t, (db) => requestAction(db, t, { actor: { type: 'owner', id: t.ownerId! }, actionType: 'campaign.plan', params: b, rationale: 'Vlasnik je sam uneo plan kampanje.' }));
  });
  app.post('/api/b/:businessId/marketing/campaigns/:id/launch', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    return withTenant(t, (db) => requestAction(db, t, { actor: { type: 'owner', id: t.ownerId! }, actionType: 'campaign.launch', params: { campaignId: id } }));
  });
  app.post('/api/b/:businessId/social/drafts', async (req) => {
    const t = tenantOf(req);
    const b = parse(z.object({ platform: z.enum(['instagram', 'facebook', 'tiktok']), topic: z.string().trim().min(3).max(500), content: z.string().max(2200).optional() }), req.body);
    return withTenant(t, async (db) => requestAction(db, t, { actor: { type: 'agent', id: 'social' }, actionType: 'social.post.draft', params: { platform: b.platform, content: b.content ?? await draftPost(db, b.topic) } }));
  });
  app.post('/api/b/:businessId/social/posts/:id/publish', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    return withTenant(t, async (db) => {
      const p = (await db.query('SELECT platform FROM social_posts WHERE id = $1', [id])).rows[0]; if (!p) throw notFound('Objava');
      const o = await requestAction(db, t, { actor: { type: 'agent', id: 'social' }, actionType: 'social.post.publish', params: { postId: id, platform: p.platform }, rationale: 'Agent predlaže objavu nacrta.' });
      if (o.status === 'needs_approval') await db.query("UPDATE social_posts SET status = 'pending_approval' WHERE id = $1", [id]);
      return o;
    });
  });
}
