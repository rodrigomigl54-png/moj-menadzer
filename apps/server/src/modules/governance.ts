import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withTenant } from '../db/tenant.js';
import { parse, tenantOf, idParams, recentAuth } from '../lib/http.js';
import { notFound, badRequest } from '../lib/errors.js';
import { audit, verifyAuditChain } from './audit.js';
import { AGENTS, agentByKey } from './agents/definitions.js';
import { ACTIONS } from './policy/actions.js';
import { decideAction } from './policy/gateway.js';

const ORDER = ['observe', 'recommend', 'autonomous'];

export function governanceRoutes(app: FastifyInstance) {
  // ── Agents ──
  app.get('/api/b/:businessId/agents', async (req) => withTenant(tenantOf(req), async (db) => {
    const settings = (await db.query('SELECT * FROM agent_settings')).rows;
    const activity = (await db.query(`SELECT actor_id, count(*)::int AS total, count(*) FILTER (WHERE status = 'needs_approval')::int AS pending,
      count(*) FILTER (WHERE status = 'denied')::int AS denied, count(*) FILTER (WHERE status IN ('succeeded','unverified'))::int AS done, max(created_at) AS last_at
      FROM action_requests WHERE actor_type = 'agent' GROUP BY actor_id`)).rows;
    return AGENTS.map((a) => ({ ...a, actionsSr: a.actions.map((x) => ({ key: x, sr: ACTIONS[x].sr, risk: ACTIONS[x].risk })),
      settings: settings.find((s) => s.agent_key === a.key), activity: activity.find((x) => x.actor_id === a.key) ?? { total: 0 } }));
  }));
  app.get('/api/b/:businessId/agents/:key/history', async (req) => {
    const { key } = parse(z.object({ businessId: z.string(), key: z.string().max(40) }), req.params);
    return withTenant(tenantOf(req), async (db) => (await db.query(
      "SELECT id, action_type, status, risk, rationale, decision, result, error, created_at FROM action_requests WHERE actor_type = 'agent' AND actor_id = $1 ORDER BY created_at DESC LIMIT 100", [key])).rows);
  });
  app.patch('/api/b/:businessId/agents/:key', async (req) => {
    const t = tenantOf(req);
    const { key } = parse(z.object({ businessId: z.string(), key: z.string().max(40) }), req.params);
    const def = agentByKey(key); if (!def) throw notFound('Agent');
    const b = parse(z.object({ enabled: z.boolean().optional(), autonomy: z.enum(['observe', 'recommend', 'autonomous']).optional(),
      allowedActions: z.array(z.string()).max(30).nullable().optional(), limits: z.object({ maxPerDay: z.number().int().min(0).max(10000).optional() }).optional() }), req.body);
    if (b.autonomy && ORDER.indexOf(b.autonomy) > ORDER.indexOf(def.maxAutonomy)) throw badRequest(`Najviši dozvoljeni nivo za ovog agenta je "${def.maxAutonomy}".`);
    if (b.allowedActions?.some((a) => !def.actions.includes(a))) throw badRequest('Neka radnja nije u opsegu agenta.');
    return withTenant(t, async (db) => {
      await db.query(`UPDATE agent_settings SET enabled = coalesce($2, enabled), autonomy = coalesce($3, autonomy),
        allowed_actions = CASE WHEN $5 THEN $4::text[] ELSE allowed_actions END, limits = coalesce($6, limits), updated_at = now() WHERE agent_key = $1`,
        [key, b.enabled ?? null, b.autonomy ?? null, b.allowedActions ?? null, b.allowedActions !== undefined, b.limits ? JSON.stringify(b.limits) : null]);
      if (b.enabled === false) {
        // Disabling an agent also cancels its pending approvals.
        await db.query("UPDATE action_requests SET status = 'cancelled' WHERE actor_type = 'agent' AND actor_id = $1 AND status = 'needs_approval'", [key]);
        await db.query("UPDATE tasks SET status = 'dismissed' WHERE kind = 'approval' AND status = 'open' AND ref_id IN (SELECT id::text FROM action_requests WHERE actor_id = $1 AND status = 'cancelled')", [key]);
      }
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'agent.updated', subjectType: 'agent', subjectId: key, data: b });
      return { ok: true };
    });
  });

  // ── Permission rules ──
  app.get('/api/b/:businessId/permissions', async (req) => withTenant(tenantOf(req), async (db) => ({
    rules: (await db.query('SELECT * FROM permission_rules ORDER BY created_at')).rows,
    actions: Object.entries(ACTIONS).map(([k, v]) => ({ key: k, ...v })),
  })));
  app.post('/api/b/:businessId/permissions', async (req) => {
    const t = tenantOf(req);
    const b = parse(z.object({ scopeType: z.enum(['global', 'agent', 'integration', 'automation']), scopeKey: z.string().max(80).nullable().optional(),
      actionType: z.string().max(60).refine((a) => a === '*' || a.endsWith('.*') || !!ACTIONS[a], 'Nepoznata radnja'), effect: z.enum(['allow', 'require_approval', 'deny']),
      limits: z.object({ maxPerDay: z.number().int().min(0).max(10000).optional(), maxSpendMinor: z.number().int().min(0).optional() }).default({}), note: z.string().max(300).optional() }), req.body);
    if (b.limits.maxSpendMinor && b.limits.maxSpendMinor > 0 && !recentAuth(req)) throw badRequest('Za odobravanje troška potrebna je ponovna potvrda lozinke.');
    return withTenant(t, async (db) => {
      const r = await db.query('INSERT INTO permission_rules(business_id, scope_type, scope_key, action_type, effect, limits, note) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
        [t.businessId, b.scopeType, b.scopeKey ?? null, b.actionType, b.effect, JSON.stringify(b.limits), b.note ?? null]);
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'permission.created', subjectId: r.rows[0].id, data: b });
      return r.rows[0];
    });
  });
  app.patch('/api/b/:businessId/permissions/:id', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    const b = parse(z.object({ active: z.boolean() }), req.body);
    return withTenant(t, async (db) => {
      const r = await db.query('UPDATE permission_rules SET active = $2 WHERE id = $1', [id, b.active]); if (!r.rowCount) throw notFound('Pravilo');
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'permission.toggled', subjectId: id, data: b });
      return { ok: true };
    });
  });
  app.delete('/api/b/:businessId/permissions/:id', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    return withTenant(t, async (db) => {
      const r = await db.query('DELETE FROM permission_rules WHERE id = $1', [id]); if (!r.rowCount) throw notFound('Pravilo');
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: 'permission.deleted', subjectId: id });
      return { ok: true };
    });
  });

  // ── Approvals & tasks ──
  app.get('/api/b/:businessId/approvals', async (req) => withTenant(tenantOf(req), async (db) => (await db.query(
    "SELECT id, actor_type, actor_id, action_type, params, rationale, risk, decision, derived_from_untrusted, created_at, expires_at FROM action_requests WHERE status = 'needs_approval' ORDER BY created_at DESC")).rows
    .map((r) => ({ ...r, actionSr: ACTIONS[r.action_type]?.sr, agentName: r.actor_type === 'agent' ? agentByKey(r.actor_id)?.name : null }))));
  app.post('/api/b/:businessId/approvals/:id', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    const b = parse(z.object({ decision: z.enum(['approve', 'reject']), modifiedParams: z.unknown().optional() }), req.body);
    return withTenant(t, (db) => decideAction(db, t, id, b.decision, { modifiedParams: b.modifiedParams, recentAuth: recentAuth(req) }));
  });
  app.get('/api/b/:businessId/actions', async (req) => {
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) }), req.query);
    return withTenant(tenantOf(req), async (db) => (await db.query('SELECT id, actor_type, actor_id, action_type, status, risk, rationale, result, error, created_at FROM action_requests ORDER BY created_at DESC LIMIT $1', [q.limit])).rows);
  });
  app.get('/api/b/:businessId/tasks', async (req) => {
    const q = parse(z.object({ status: z.enum(['open', 'done', 'dismissed', 'all']).default('open') }), req.query);
    return withTenant(tenantOf(req), async (db) => (await db.query(
      "SELECT * FROM tasks WHERE ($1 = 'all' OR status = $1) ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, created_at DESC LIMIT 300", [q.status])).rows);
  });
  app.patch('/api/b/:businessId/tasks/:id', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    const b = parse(z.object({ status: z.enum(['open', 'done', 'dismissed']) }), req.body);
    return withTenant(t, async (db) => {
      const task = (await db.query('SELECT kind FROM tasks WHERE id = $1', [id])).rows[0];
      if (!task) throw notFound('Zadatak');
      if (task.kind === 'approval') throw badRequest('Zadatak odobrenja se rešava odobravanjem ili odbijanjem zahteva.');
      await db.query('UPDATE tasks SET status = $2 WHERE id = $1', [id, b.status]);
      return { ok: true };
    });
  });

  // ── Audit ──
  app.get('/api/b/:businessId/audit', async (req) => {
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(500).default(100), type: z.string().max(60).optional() }), req.query);
    return withTenant(tenantOf(req), async (db) => (await db.query(
      "SELECT id, actor_type, actor_id, event_type, subject_type, subject_id, data, created_at FROM audit_events WHERE business_id = app_business_id() AND ($2::text IS NULL OR event_type LIKE $2 || '%') ORDER BY id DESC LIMIT $1",
      [q.limit, q.type ?? null])).rows);
  });
  app.get('/api/b/:businessId/audit/verify', async (req) => {
    const t = tenantOf(req);
    return withTenant(t, (db) => verifyAuditChain(db, t.businessId));
  });
}
