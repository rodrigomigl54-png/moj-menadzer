import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/pool.js';
import { withTenant, withGlobal } from '../../db/tenant.js';
import { parse, tenantOf, idParams, recentAuth } from '../../lib/http.js';
import { notFound, badRequest } from '../../lib/errors.js';
import { audit } from '../audit.js';
import { registerExecutor, requestAction, type Tenant } from '../policy/gateway.js';

export const TRIGGERS = { 'order.paid': 'Plaćena narudžbina', 'order.created': 'Nova narudžbina', 'message.received': 'Primljena poruka', 'customer.created': 'Novi kupac', 'schedule.daily': 'Jednom dnevno' } as const;
const actionSpec = z.discriminatedUnion('type', [
  z.object({ type: z.literal('message.send'), body: z.string().min(1).max(1000), messageType: z.enum(['transactional', 'support', 'followup', 'promotional']) }),
  z.object({ type: z.literal('task.create'), title: z.string().min(2).max(200) }),
  z.object({ type: z.literal('followup.stale'), afterDays: z.number().int().min(1).max(30) }),
]);
const automationSchema = z.object({ name: z.string().trim().min(2).max(120), description: z.string().max(1000).default(''), trigger: z.object({ type: z.enum(Object.keys(TRIGGERS) as [keyof typeof TRIGGERS]) }),
  conditions: z.array(z.object({ field: z.enum(['channel', 'newCustomer', 'totalMinorGte']), equals: z.union([z.string(), z.boolean(), z.number()]) })).max(5).default([]),
  actions: z.array(actionSpec).min(1).max(5), limits: z.object({ maxRunsPerDay: z.number().int().min(1).max(500).default(50) }).default({ maxRunsPerDay: 50 }), rationale: z.string().max(1000).optional() });
export type AutomationInput = z.infer<typeof automationSchema>;

registerExecutor('automation.propose', {
  schema: automationSchema,
  async execute(db, t, p, actor) {
    const dup = await db.query("SELECT id FROM automations WHERE name = $1 AND state <> 'disabled'", [p.name]);
    if (dup.rowCount) return { verified: true, summary: 'Ista automatizacija je već predložena.', data: { automationId: dup.rows[0].id, duplicate: true } };
    const r = await db.query(`INSERT INTO automations(business_id, name, description, trigger, conditions, actions, limits, state, proposed_by, rationale) VALUES ($1,$2,$3,$4,$5,$6,$7,'proposed',$8,$9) RETURNING id`,
      [t.businessId, p.name, p.description, JSON.stringify(p.trigger), JSON.stringify(p.conditions), JSON.stringify(p.actions), JSON.stringify(p.limits), `${actor.type}:${actor.id}`, p.rationale ?? null]);
    return { verified: true, summary: `Predložena automatizacija „${p.name}” — NEAKTIVNA dok je vi ne uključite.`, data: { automationId: r.rows[0].id } };
  },
});
registerExecutor('automation.enable', {
  schema: z.object({ automationId: z.string().uuid() }),
  async execute(db, _t, p) {
    const r = await db.query("UPDATE automations SET state = 'enabled', updated_at = now() WHERE id = $1 AND state IN ('proposed','disabled','paused') RETURNING name", [p.automationId]);
    if (!r.rowCount) throw notFound('Automatizacija');
    return { verified: true, summary: `Automatizacija „${r.rows[0].name}” je uključena.` };
  },
});

function render(tpl: string, data: Record<string, unknown>) { return tpl.replace(/\{(\w+)\}/g, (_, k) => String(data[k] ?? '')).slice(0, 1000); }
function conditionsMet(a: any, ev: any) {
  return (a.conditions ?? []).every((c: any) => c.field === 'totalMinorGte' ? Number(ev.totalMinor ?? 0) >= Number(c.equals) : ev[c.field] === c.equals);
}

async function runAutomation(db: Db, t: Tenant, a: any, ev: { id: number | string; type: string; data: any }) {
  const today = Number((await db.query("SELECT count(*) FROM automation_runs WHERE automation_id = $1 AND created_at > now() - interval '1 day'", [a.id])).rows[0].count);
  if (today >= (a.limits?.maxRunsPerDay ?? 50)) {
    await db.query("INSERT INTO automation_runs(business_id, automation_id, event, status, detail) VALUES ($1,$2,$3,'blocked',$4)", [t.businessId, a.id, JSON.stringify(ev), JSON.stringify({ reason: 'Dnevni limit pokretanja.' })]);
    return;
  }
  const data: Record<string, unknown> = { ...ev.data };
  if (ev.data.orderId) {
    const o = (await db.query('SELECT number, customer_id, customer_name, total_minor FROM orders WHERE id = $1', [ev.data.orderId])).rows[0];
    if (o) Object.assign(data, { orderNumber: o.number, customerId: o.customer_id, customerName: o.customer_name, totalMinor: Number(o.total_minor), channel: 'email' });
  }
  if (data.customerId && !data.customerName) data.customerName = (await db.query('SELECT name FROM customers WHERE id = $1', [data.customerId])).rows[0]?.name;
  if (!conditionsMet(a, data)) { await db.query("INSERT INTO automation_runs(business_id, automation_id, event, status) VALUES ($1,$2,$3,'skipped')", [t.businessId, a.id, JSON.stringify(ev)]); return; }
  const results = [];
  for (const act of a.actions) {
    const actor = { type: 'automation' as const, id: a.id };
    const idem = `auto:${a.id}:${ev.id}:${results.length}`;
    if (act.type === 'message.send') {
      if (!data.customerId) { results.push({ type: act.type, status: 'skipped', reason: 'Događaj nema kupca.' }); continue; }
      const o = await requestAction(db, t, { actor, actionType: 'message.send', idempotencyKey: idem, rationale: `Automatizacija „${a.name}”`,
        params: { customerId: data.customerId, conversationId: data.conversationId ?? null, channel: data.channel ?? 'email', body: render(act.body, data), messageType: act.messageType } });
      results.push({ type: act.type, status: o.status, summary: o.summary });
    } else if (act.type === 'task.create') {
      const o = await requestAction(db, t, { actor, actionType: 'task.create', idempotencyKey: idem, params: { title: render(act.title, data), kind: 'todo' } });
      results.push({ type: act.type, status: o.status });
    } else if (act.type === 'followup.stale') {
      const stale = (await db.query(`SELECT v.id, v.customer_id, c.name FROM conversations v JOIN customers c ON c.id = v.customer_id WHERE v.status = 'waiting_customer'
        AND v.last_message_at < now() - make_interval(days => $1) AND NOT EXISTS (SELECT 1 FROM followups f WHERE f.customer_id = v.customer_id AND f.status = 'open') LIMIT 20`, [act.afterDays])).rows;
      for (const s of stale) await requestAction(db, t, { actor, actionType: 'followup.create', idempotencyKey: `${idem}:${s.id}`, params: { customerId: s.customer_id, title: `Javiti se ponovo: ${s.name}` } });
      results.push({ type: act.type, status: 'succeeded', count: stale.length });
    }
  }
  const status = results.every((r) => r.status === 'succeeded' || r.status === 'skipped') ? 'succeeded' : results.some((r) => r.status === 'succeeded') ? 'partial' : results.some((r) => r.status === 'denied') ? 'blocked' : 'failed';
  await db.query('INSERT INTO automation_runs(business_id, automation_id, event, status, detail) VALUES ($1,$2,$3,$4,$5)', [t.businessId, a.id, JSON.stringify(ev), status, JSON.stringify({ results })]);
}

/** Event-driven automation engine: processes new events for businesses that have enabled automations. */
export async function runAutomationsOnce() {
  const businesses = await withGlobal(async (db) => (await db.query('SELECT business_id FROM sys_businesses_with_enabled_automations()')).rows.map((r) => r.business_id as string));
  for (const businessId of businesses) {
    await withTenant({ businessId }, async (db) => {
      const t = { businessId, ownerId: null };
      const b = (await db.query('SELECT emergency_stop FROM businesses WHERE id = $1', [businessId])).rows[0];
      if (b.emergency_stop) return;
      await db.query('INSERT INTO automation_cursors(business_id, last_event_id) VALUES ($1, 0) ON CONFLICT DO NOTHING', [businessId]);
      const cur = (await db.query('SELECT * FROM automation_cursors WHERE business_id = $1 FOR UPDATE', [businessId])).rows[0];
      const autos = (await db.query("SELECT * FROM automations WHERE state = 'enabled'")).rows;
      const events = (await db.query('SELECT id, type, data FROM events WHERE id > $1 ORDER BY id LIMIT 200', [cur.last_event_id])).rows;
      for (const ev of events) for (const a of autos.filter((x) => x.trigger.type === ev.type)) await runAutomation(db, t, a, ev);
      const today = new Date().toISOString().slice(0, 10);
      if (cur.last_daily?.toISOString?.().slice(0, 10) !== today && String(cur.last_daily ?? '').slice(0, 10) !== today) {
        for (const a of autos.filter((x) => x.trigger.type === 'schedule.daily')) await runAutomation(db, t, a, { id: `daily-${today}`, type: 'schedule.daily', data: {} });
        await db.query('UPDATE automation_cursors SET last_daily = $2 WHERE business_id = $1', [businessId, today]);
      }
      if (events.length) await db.query('UPDATE automation_cursors SET last_event_id = $2 WHERE business_id = $1', [businessId, events.at(-1).id]);
    });
  }
}
/** Start the cursor at the current end so enabling an automation never replays history. */
async function initCursor(db: Db, businessId: string) {
  await db.query('INSERT INTO automation_cursors(business_id, last_event_id) VALUES ($1, coalesce((SELECT max(id) FROM events), 0)) ON CONFLICT (business_id) DO UPDATE SET last_event_id = greatest(automation_cursors.last_event_id, EXCLUDED.last_event_id)', [businessId]);
}

/** Automation agent: detects patterns in the business's own data and proposes (disabled) automations with evidence. */
export async function detectPatterns(db: Db, t: Tenant) {
  const n = async (sql: string) => Number((await db.query(sql)).rows[0].n);
  const proposals: AutomationInput[] = [];
  const paid = await n("SELECT count(*) AS n FROM events WHERE type = 'order.paid'");
  const handovers = await n("SELECT count(*) AS n FROM tasks WHERE kind = 'todo' AND ref_type = 'conversation'");
  const newCustomers = await n("SELECT count(*) AS n FROM events WHERE type = 'customer.created'");
  const waiting = await n("SELECT count(*) AS n FROM conversations WHERE status = 'waiting_customer' AND last_message_at < now() - interval '2 days'");
  if (paid >= 1) proposals.push({ name: 'Potvrda plaćene narudžbine', description: 'Kupcu se šalje transakciona potvrda kada je narudžbina plaćena.', trigger: { type: 'order.paid' }, conditions: [],
    actions: [{ type: 'message.send', messageType: 'transactional', body: 'Poštovani {customerName}, vaša narudžbina #{orderNumber} je plaćena i u pripremi. Hvala!' }], limits: { maxRunsPerDay: 100 }, rationale: `Zabeleženo ${paid} plaćenih narudžbina; potvrda je transakciona poruka (ne zahteva marketinšku saglasnost).` });
  if (handovers >= 2) proposals.push({ name: 'Zadatak za upite bez odgovora', description: 'Za svaku novu poruku kupca kreira se zadatak, da ništa ne ostane bez odgovora.', trigger: { type: 'message.received' }, conditions: [],
    actions: [{ type: 'task.create', title: 'Proveriti poruku kupca ({channel})' }], limits: { maxRunsPerDay: 100 }, rationale: `${handovers} razgovora je čekalo vaš odgovor.` });
  if (waiting >= 1 || handovers >= 1) proposals.push({ name: 'Dnevni follow-up za razgovore bez odgovora', description: 'Jednom dnevno pravi podsetnik za kupce koji nisu odgovorili 2 dana.', trigger: { type: 'schedule.daily' }, conditions: [],
    actions: [{ type: 'followup.stale', afterDays: 2 }], limits: { maxRunsPerDay: 1 }, rationale: `${waiting} razgovora trenutno čeka kupca duže od 2 dana.` });
  if (newCustomers >= 3) proposals.push({ name: 'Zadatak za novog kupca', description: 'Podsetnik da se novi kupac doda u odgovarajući segment.', trigger: { type: 'customer.created' }, conditions: [],
    actions: [{ type: 'task.create', title: 'Novi kupac: proveriti podatke' }], limits: { maxRunsPerDay: 50 }, rationale: `${newCustomers} novih kupaca zabeleženo.` });
  const outcomes = [];
  for (const p of proposals) outcomes.push(await requestAction(db, t, { actor: { type: 'agent', id: 'automation' }, actionType: 'automation.propose', params: p, rationale: p.rationale, idempotencyKey: `pattern:${p.name}:${new Date().toISOString().slice(0, 10)}` }));
  return { analyzed: { paid, handovers, newCustomers, waiting }, proposals: outcomes };
}

export function automationRoutes(app: FastifyInstance) {
  app.get('/api/b/:businessId/automations', async (req) => withTenant(tenantOf(req), async (db) => ({
    triggers: TRIGGERS,
    automations: (await db.query(`SELECT a.*, (SELECT json_agg(r ORDER BY r.created_at DESC) FROM (SELECT status, detail, created_at FROM automation_runs WHERE automation_id = a.id ORDER BY created_at DESC LIMIT 10) r) AS runs
      FROM automations a ORDER BY a.created_at DESC`)).rows })));
  app.post('/api/b/:businessId/automations', async (req) => {
    const t = tenantOf(req); const b = parse(automationSchema, req.body);
    return withTenant(t, (db) => requestAction(db, t, { actor: { type: 'owner', id: t.ownerId! }, actionType: 'automation.propose', params: b }));
  });
  app.post('/api/b/:businessId/automations/detect', async (req) => { const t = tenantOf(req); return withTenant(t, (db) => detectPatterns(db, t)); });
  app.post('/api/b/:businessId/automations/:id/state', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    const b = parse(z.object({ state: z.enum(['enabled', 'disabled', 'paused']) }), req.body);
    return withTenant(t, async (db) => {
      if (b.state === 'enabled') { await initCursor(db, t.businessId); return requestAction(db, t, { actor: { type: 'owner', id: t.ownerId! }, actionType: 'automation.enable', params: { automationId: id }, recentAuth: recentAuth(req) }); }
      const r = await db.query('UPDATE automations SET state = $2, updated_at = now() WHERE id = $1', [id, b.state]); if (!r.rowCount) throw notFound('Automatizacija');
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: `automation.${b.state}`, subjectId: id });
      return { status: 'succeeded', summary: b.state === 'paused' ? 'Automatizacija pauzirana.' : 'Automatizacija isključena.' };
    });
  });
  app.delete('/api/b/:businessId/automations/:id', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    return withTenant(t, async (db) => { const r = await db.query("DELETE FROM automations WHERE id = $1 AND state <> 'enabled'", [id]); if (!r.rowCount) throw badRequest('Isključite automatizaciju pre brisanja.'); return { ok: true }; });
  });
}
