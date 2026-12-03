import { z } from 'zod';
import type { Db } from '../../db/pool.js';
import { ACTIONS } from './actions.js';
import { evaluate, type ActorType, type Decision, type Reason, type PolicyRule } from './engine.js';
import { agentByKey } from '../agents/definitions.js';
import { audit } from '../audit.js';
import { AppError, badRequest, notFound, conflict } from '../../lib/errors.js';
import { randomToken } from '../../lib/crypto.js';

export interface Tenant { businessId: string; ownerId: string | null }
export interface Actor { type: ActorType; id: string }
export interface ExecResult { verified: boolean; summary: string; data?: Record<string, unknown> }
export interface PrecheckResult { deny?: Reason[]; requireApproval?: Reason[]; costMinor?: number }
export interface Executor<P = any> {
  schema: z.ZodType<P>;
  precheck?: (db: Db, tenant: Tenant, params: P, actor: Actor) => Promise<PrecheckResult>;
  execute: (db: Db, tenant: Tenant, params: P, actor: Actor, requestId: string) => Promise<ExecResult>;
}
const executors = new Map<string, Executor>();
export function registerExecutor<P>(type: string, ex: Executor<P>) {
  if (!ACTIONS[type]) throw new Error(`registerExecutor: unknown action ${type}`);
  executors.set(type, ex as Executor);
}
export const hasExecutor = (t: string) => executors.has(t);

export interface ActionInput {
  actor: Actor; actionType: string; params: unknown; rationale?: string;
  idempotencyKey?: string; derivedFromUntrusted?: boolean; recentAuth?: boolean;
}
export interface ActionOutcome {
  id: string | null; actionType: string; status: string; effect: Decision['effect'];
  reasons: Reason[]; summary: string; result?: Record<string, unknown> | null; error?: string | null;
}

/** Channel → integration key mapping (website channels share the built-in "website" integration). */
export function integrationKeyFor(channel: string) {
  return ['web_chat', 'web_form', 'web_voice'].includes(channel) ? 'website' : channel;
}

function localHour(tz: string, d = new Date()) {
  return Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: tz }).format(d)) % 24;
}
function startOfLocalDay(tz: string, d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  // Approximation adequate for daily limits: midnight local expressed via offset of now.
  const offsetMin = -new Date(d.toLocaleString('en-US', { timeZone: 'UTC' })).getTime() / 60000 + new Date(d.toLocaleString('en-US', { timeZone: tz })).getTime() / 60000;
  return new Date(new Date(`${parts}T00:00:00Z`).getTime() - offsetMin * 60000);
}

async function buildContext(db: Db, tenant: Tenant, input: ActionInput, params: any, pre: PrecheckResult, approved: boolean) {
  const b = (await db.query('SELECT emergency_stop, settings, region FROM businesses WHERE id = $1', [tenant.businessId])).rows[0];
  if (!b) throw notFound('Biznis');
  const tz = b.region?.timeZone ?? 'Europe/Belgrade';
  const def = ACTIONS[input.actionType];
  let agent;
  if (input.actor.type === 'agent') {
    const d = agentByKey(input.actor.id);
    const s = (await db.query('SELECT enabled, autonomy, allowed_actions, limits FROM agent_settings WHERE agent_key = $1', [input.actor.id])).rows[0];
    if (d && s) agent = { enabled: s.enabled, autonomy: s.autonomy, definitionActions: d.actions, allowedActions: s.allowed_actions, limits: s.limits };
  }
  let automation;
  if (input.actor.type === 'automation') {
    const a = (await db.query('SELECT state FROM automations WHERE id::text = $1', [input.actor.id])).rows[0];
    automation = { state: a?.state ?? 'missing' };
  }
  let integration;
  if (def?.integrationParam && params?.[def.integrationParam]) {
    const key = integrationKeyFor(String(params[def.integrationParam]));
    const i = (await db.query('SELECT enabled FROM integrations WHERE connector_key = $1', [key])).rows[0];
    integration = { key, enabled: !!i?.enabled, exists: !!i };
  }
  const rules: PolicyRule[] = (await db.query('SELECT scope_type, scope_key, action_type, effect, limits, active FROM permission_rules WHERE active')).rows
    .map((r) => ({ scopeType: r.scope_type, scopeKey: r.scope_key, actionType: r.action_type, effect: r.effect, limits: r.limits ?? {}, active: r.active }));
  const usageToday = Number((await db.query(
    `SELECT count(*) FROM action_requests WHERE action_type = $1 AND actor_type = $2 AND actor_id = $3
       AND status IN ('succeeded','unverified','executing') AND created_at >= $4`,
    [input.actionType, input.actor.type, input.actor.id, startOfLocalDay(tz)])).rows[0].count);
  const q = b.settings?.quietHours ?? { start: 21, end: 9 };
  const h = localHour(tz);
  const quietHours = q.start > q.end ? (h >= q.start || h < q.end) : (h >= q.start && h < q.end);
  return {
    emergencyStop: b.emergency_stop, actor: input.actor, agent, automation, integration, rules, usageToday,
    costMinor: pre.costMinor, quietHours, approved, recentAuth: input.recentAuth,
    derivedFromUntrusted: input.derivedFromUntrusted, domain: { deny: pre.deny, requireApproval: pre.requireApproval },
  };
}

function summaryFor(status: string, def: { sr: string }, reasons: Reason[], result?: ExecResult | null, error?: string | null) {
  switch (status) {
    case 'succeeded': return result?.summary ?? `${def.sr}: izvršeno i provereno.`;
    case 'unverified': return `${def.sr}: izvršeno, ali rezultat nije moguće potvrditi. ${result?.summary ?? ''}`.trim();
    case 'failed': return `${def.sr}: NEUSPEŠNO — ${error ?? 'nepoznata greška'}.`;
    case 'needs_approval': return `${def.sr}: čeka vaše odobrenje (${reasons.map((r) => r.message).join(' ')})`;
    case 'denied': return `${def.sr}: odbijeno — ${reasons.map((r) => r.message).join(' ')}`;
    default: return `${def.sr}: ${status}`;
  }
}

async function runExecutor(db: Db, tenant: Tenant, id: string, type: string, params: any, actor: Actor) {
  const ex = executors.get(type)!;
  await db.query("UPDATE action_requests SET status = 'executing', executed_at = now() WHERE id = $1", [id]);
  await db.query('SAVEPOINT exec');
  try {
    const res = await ex.execute(db, tenant, params, actor, id);
    await db.query('RELEASE SAVEPOINT exec');
    const status = res.verified ? 'succeeded' : 'unverified';
    await db.query('UPDATE action_requests SET status = $2, result = $3 WHERE id = $1', [id, status, JSON.stringify({ summary: res.summary, ...res.data })]);
    await audit(db, { businessId: tenant.businessId, ownerId: tenant.ownerId, actorType: actor.type, actorId: actor.id, eventType: `action.${status}`, subjectType: 'action_request', subjectId: id, data: { type, summary: res.summary } });
    return { status, result: res, error: null as string | null };
  } catch (e) {
    await db.query('ROLLBACK TO SAVEPOINT exec');
    const msg = e instanceof AppError ? e.message : (e as Error).message ?? String(e);
    await db.query("UPDATE action_requests SET status = 'failed', error = $2 WHERE id = $1", [id, msg.slice(0, 1000)]);
    await db.query("INSERT INTO tasks(business_id, kind, title, detail, severity, ref_type, ref_id) VALUES ($1,'failure',$2,$3,'warning','action_request',$4)",
      [tenant.businessId, `Neuspešno: ${ACTIONS[type].sr}`, msg.slice(0, 500), id]);
    await audit(db, { businessId: tenant.businessId, ownerId: tenant.ownerId, actorType: actor.type, actorId: actor.id, eventType: 'action.failed', subjectType: 'action_request', subjectId: id, data: { type, error: msg } });
    return { status: 'failed', result: null, error: msg };
  }
}

/** The single entry point for state-changing actions: validate → policy → (approval) → execute → verify → audit. */
export async function requestAction(db: Db, tenant: Tenant, input: ActionInput): Promise<ActionOutcome> {
  const def = ACTIONS[input.actionType];
  const ex = executors.get(input.actionType);
  if (!def || !ex) {
    const d = evaluate(input.actionType, { emergencyStop: false, actor: input.actor, rules: [], usageToday: 0 });
    return { id: null, actionType: input.actionType, status: 'denied', effect: 'deny', reasons: d.reasons, summary: `Radnja odbijena: ${d.reasons[0].message}` };
  }
  const parsed = ex.schema.safeParse(input.params);
  if (!parsed.success) throw badRequest('Neispravni parametri radnje.', parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  const params = parsed.data;
  const idem = input.idempotencyKey ?? randomToken(12);
  const existing = (await db.query('SELECT id, status, decision, result, error FROM action_requests WHERE idempotency_key = $1', [idem])).rows[0];
  if (existing) {
    return { id: existing.id, actionType: input.actionType, status: existing.status, effect: existing.decision.effect, reasons: existing.decision.reasons ?? [],
      summary: 'Ista radnja je već obrađena (idempotentnost) — nije ponovljena.', result: existing.result, error: existing.error };
  }
  const pre = ex.precheck ? await ex.precheck(db, tenant, params, input.actor) : {};
  const ctx = await buildContext(db, tenant, input, params, pre, false);
  const decision = evaluate(input.actionType, ctx);
  const initial = decision.effect === 'allow' ? 'approved' : decision.effect === 'deny' ? 'denied' : 'needs_approval';
  const ins = await db.query(
    `INSERT INTO action_requests(business_id, actor_type, actor_id, action_type, params, rationale, idempotency_key, status, risk, derived_from_untrusted, decision, decided_at, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, now(), CASE WHEN $8 = 'needs_approval' THEN now() + interval '72 hours' END) RETURNING id`,
    [tenant.businessId, input.actor.type, input.actor.id, input.actionType, JSON.stringify(params), input.rationale ?? null, idem, initial, decision.risk,
     !!input.derivedFromUntrusted, JSON.stringify(decision)]);
  const id: string = ins.rows[0].id;
  await audit(db, { businessId: tenant.businessId, ownerId: tenant.ownerId, actorType: input.actor.type, actorId: input.actor.id, eventType: 'policy.decision',
    subjectType: 'action_request', subjectId: id, data: { type: input.actionType, effect: decision.effect, reasons: decision.reasons.map((r) => r.code) } });

  if (decision.effect === 'deny') {
    return { id, actionType: input.actionType, status: 'denied', effect: 'deny', reasons: decision.reasons, summary: summaryFor('denied', def, decision.reasons) };
  }
  if (decision.effect === 'require_approval') {
    await db.query("INSERT INTO tasks(business_id, kind, title, detail, severity, ref_type, ref_id) VALUES ($1,'approval',$2,$3,$4,'action_request',$5)",
      [tenant.businessId, `Odobrenje: ${def.sr}`, input.rationale ?? decision.reasons.map((r) => r.message).join(' '), def.risk === 'low' ? 'info' : 'warning', id]);
    return { id, actionType: input.actionType, status: 'needs_approval', effect: 'require_approval', reasons: decision.reasons, summary: summaryFor('needs_approval', def, decision.reasons) };
  }
  const run = await runExecutor(db, tenant, id, input.actionType, params, input.actor);
  return { id, actionType: input.actionType, status: run.status, effect: 'allow', reasons: decision.reasons,
    summary: summaryFor(run.status, def, decision.reasons, run.result, run.error), result: run.result?.data ?? null, error: run.error };
}

/** Owner decision on a pending action. Approval re-runs every hard policy check before execution. */
export async function decideAction(db: Db, tenant: Tenant, id: string, decision: 'approve' | 'reject', opts: { modifiedParams?: unknown; recentAuth?: boolean } = {}): Promise<ActionOutcome> {
  const r = (await db.query('SELECT * FROM action_requests WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (!r) throw notFound('Zahtev');
  const def = ACTIONS[r.action_type];
  if (r.status !== 'needs_approval') throw conflict('Zahtev više ne čeka odobrenje.');
  if (r.expires_at && new Date(r.expires_at) < new Date()) {
    await db.query("UPDATE action_requests SET status = 'expired' WHERE id = $1", [id]);
    throw conflict('Zahtev je istekao (72 h).');
  }
  await db.query("UPDATE tasks SET status = 'done' WHERE ref_type = 'action_request' AND ref_id = $1", [id]);
  const actor: Actor = { type: r.actor_type, id: r.actor_id };
  if (decision === 'reject') {
    await db.query("UPDATE action_requests SET status = 'rejected', decided_at = now() WHERE id = $1", [id]);
    await audit(db, { businessId: tenant.businessId, ownerId: tenant.ownerId, actorType: 'owner', actorId: tenant.ownerId, eventType: 'approval.rejected', subjectType: 'action_request', subjectId: id, data: { type: r.action_type } });
    return { id, actionType: r.action_type, status: 'rejected', effect: 'deny', reasons: [{ code: 'owner_rejected', message: 'Vlasnik je odbio.' }], summary: `${def.sr}: odbijeno od strane vlasnika.` };
  }
  const ex = executors.get(r.action_type)!;
  let params = r.params;
  if (opts.modifiedParams !== undefined) {
    const p = ex.schema.safeParse(opts.modifiedParams);
    if (!p.success) throw badRequest('Izmenjeni parametri nisu ispravni.', p.error.issues.map((i) => i.message));
    params = p.data;
    await db.query('UPDATE action_requests SET params = $2 WHERE id = $1', [id, JSON.stringify(params)]);
  }
  const pre = ex.precheck ? await ex.precheck(db, tenant, params, actor) : {};
  const ctx = await buildContext(db, tenant, { actor, actionType: r.action_type, params, recentAuth: opts.recentAuth, derivedFromUntrusted: r.derived_from_untrusted }, params, pre, true);
  const d = evaluate(r.action_type, ctx);
  await audit(db, { businessId: tenant.businessId, ownerId: tenant.ownerId, actorType: 'owner', actorId: tenant.ownerId, eventType: 'approval.approved', subjectType: 'action_request', subjectId: id, data: { type: r.action_type, recheck: d.effect } });
  if (d.effect !== 'allow') {
    await db.query("UPDATE action_requests SET status = 'denied', decision = $2 WHERE id = $1", [id, JSON.stringify(d)]);
    return { id, actionType: r.action_type, status: 'denied', effect: 'deny', reasons: d.reasons, summary: summaryFor('denied', def, d.reasons) };
  }
  await db.query("UPDATE action_requests SET status = 'approved', decided_at = now(), decision = $2 WHERE id = $1", [id, JSON.stringify(d)]);
  const run = await runExecutor(db, tenant, id, r.action_type, params, actor);
  return { id, actionType: r.action_type, status: run.status, effect: 'allow', reasons: d.reasons, summary: summaryFor(run.status, def, d.reasons, run.result, run.error), result: run.result?.data ?? null, error: run.error };
}
