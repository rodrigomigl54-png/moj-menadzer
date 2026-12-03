import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/pool.js';
import { withTenant } from '../../db/tenant.js';
import { parse, tenantOf, idParams } from '../../lib/http.js';
import { notFound } from '../../lib/errors.js';
import { audit } from '../audit.js';
import { registerExecutor, requestAction, type Tenant } from '../policy/gateway.js';

/** Two-proportion z-test. Returns z, two-sided p-value and difference. Pure function (unit-tested). */
export function twoProportion(s1: number, n1: number, s2: number, n2: number) {
  if (n1 === 0 || n2 === 0) return { z: 0, p: 1, diff: 0 };
  const p1 = s1 / n1, p2 = s2 / n2, pp = (s1 + s2) / (n1 + n2);
  const se = Math.sqrt(pp * (1 - pp) * (1 / n1 + 1 / n2));
  if (se === 0) return { z: 0, p: 1, diff: p1 - p2 };
  const z = (p1 - p2) / se;
  return { z, p: 2 * (1 - normCdf(Math.abs(z))), diff: p1 - p2 };
}
function normCdf(x: number) { // Abramowitz-Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * x / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return 0.5 * (1 + y);
}
export const MIN_TRIALS = 30;
/** Confidence rules (doc 10): small samples never produce more than an "observation". */
export function assess(a: { s: number; n: number }, b: { s: number; n: number }) {
  const t = twoProportion(a.s, a.n, b.s, b.n);
  if (a.n < MIN_TRIALS || b.n < MIN_TRIALS) return { ...t, confidence: 'low' as const, status: 'observation' as const, note: `Premalo podataka (potrebno najmanje ${MIN_TRIALS} po varijanti).` };
  if (t.p < 0.01 && Math.min(a.n, b.n) >= 100) return { ...t, confidence: 'high' as const, status: 'candidate' as const, note: 'Statistički značajna razlika (p < 0,01).' };
  if (t.p < 0.05) return { ...t, confidence: 'medium' as const, status: 'candidate' as const, note: 'Verovatna razlika (p < 0,05) — potrebna potvrda.' };
  return { ...t, confidence: 'low' as const, status: 'observation' as const, note: 'Razlika nije statistički značajna.' };
}

const lessonSchema = z.object({ title: z.string().min(3).max(200), scope: z.string().max(100), action: z.string().max(300), context: z.string().max(500), outcome: z.string().max(500),
  evidence: z.record(z.string(), z.unknown()), confidence: z.enum(['low', 'medium', 'high']), status: z.enum(['observation', 'candidate']), recommendation: z.string().max(500) });
registerExecutor('lesson.record', {
  schema: lessonSchema,
  async execute(db, t, p) {
    const dup = await db.query("SELECT id FROM lessons WHERE title = $1 AND status IN ('observation','candidate','validated')", [p.title]);
    if (dup.rowCount) { await db.query('UPDATE lessons SET evidence = $2, confidence = $3, updated_at = now() WHERE id = $1', [dup.rows[0].id, JSON.stringify(p.evidence), p.confidence]); return { verified: true, summary: 'Lekcija ažurirana novim dokazima.', data: { lessonId: dup.rows[0].id } }; }
    const r = await db.query(`INSERT INTO lessons(business_id, title, scope, action, context, outcome, evidence, confidence, status, recommendation, review_at, expires_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now() + interval '30 days', now() + interval '90 days') RETURNING id`,
      [t.businessId, p.title, p.scope, p.action, p.context, p.outcome, JSON.stringify(p.evidence), p.confidence, p.status, p.recommendation]);
    return { verified: true, summary: `Zabeležena ${p.status === 'candidate' ? 'kandidat-lekcija' : 'opservacija'}: ${p.title}`, data: { lessonId: r.rows[0].id } };
  },
});

/** Analysis agent: derives outcomes from this business's own data only (never cross-business). */
export async function analyze(db: Db, t: Tenant) {
  // 1) Reply rate within 48h after outbound messages, by author (AI vs owner) — real local data.
  const rows = (await db.query(`SELECT m.author, count(*)::int AS n, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM messages r WHERE r.conversation_id = m.conversation_id AND r.direction = 'inbound'
      AND r.created_at > m.created_at AND r.created_at < m.created_at + interval '48 hours'))::int AS s
    FROM messages m WHERE m.direction = 'outbound' AND m.delivery_status IN ('delivered','read','sent') AND m.author IN ('ai','owner') GROUP BY m.author`)).rows;
  const ai = rows.find((r) => r.author === 'ai') ?? { n: 0, s: 0 }, own = rows.find((r) => r.author === 'owner') ?? { n: 0, s: 0 };
  const out = [];
  await db.query("DELETE FROM outcome_records WHERE subject_type = 'reply_author' AND period = 'all'");
  for (const [k, v] of [['ai', ai], ['owner', own]] as const) await db.query("INSERT INTO outcome_records(business_id, subject_type, subject_id, metric, successes, trials, period) VALUES ($1,'reply_author',$2,'reply_48h',$3,$4,'all')", [t.businessId, k, v.s, v.n]);
  const a1 = assess({ s: ai.s, n: ai.n }, { s: own.s, n: own.n });
  if (ai.n + own.n > 0) out.push(await requestAction(db, t, { actor: { type: 'agent', id: 'analysis' }, actionType: 'lesson.record', params: {
    title: 'Stopa odgovora kupaca: AI odgovori vs. odgovori vlasnika', scope: 'komunikacija', action: 'Ko odgovara kupcu', context: 'Svi kanali, ovaj biznis', outcome: `AI ${ai.s}/${ai.n}, vlasnik ${own.s}/${own.n} (kupac odgovori u 48h)`,
    evidence: { ai, owner: own, p: Number(a1.p.toFixed(4)), simulated: false }, confidence: a1.confidence, status: a1.status, recommendation: `${a1.note} ${a1.status === 'candidate' ? (a1.diff > 0 ? 'AI odgovori podstiču više odgovora.' : 'Lični odgovori vlasnika podstiču više odgovora.') : 'Nastavite da prikupljate podatke.'}` } }));
  // 2) Simulated campaign variants (clearly flagged as simulated).
  const camp = (await db.query("SELECT subject_id, sum(successes)::int AS s, sum(trials)::int AS n FROM outcome_records WHERE subject_type = 'campaign_variant' GROUP BY subject_id ORDER BY subject_id")).rows;
  if (camp.length >= 2) {
    const [A, B] = camp; const r = assess({ s: A.s, n: A.n }, { s: B.s, n: B.n });
    out.push(await requestAction(db, t, { actor: { type: 'agent', id: 'analysis' }, actionType: 'lesson.record', params: {
      title: `Varijante kampanje ${A.subject_id} vs ${B.subject_id} (SIMULACIJA)`, scope: 'marketing', action: 'Izbor poruke kampanje', context: 'Simulirani rezultati — nisu stvarni kupci', outcome: `${A.subject_id}: ${A.s}/${A.n}, ${B.subject_id}: ${B.s}/${B.n}`,
      evidence: { A, B, p: Number(r.p.toFixed(4)), simulated: true }, confidence: r.confidence === 'high' ? 'medium' : r.confidence, status: r.status, recommendation: `${r.note} Rezultati su simulirani i ne smeju se koristiti kao stvarni dokaz.` } }));
  }
  return { outcomes: out, replyRates: { ai, owner: own } };
}

export function learningRoutes(app: FastifyInstance) {
  app.get('/api/b/:businessId/learning', async (req) => withTenant(tenantOf(req), async (db) => ({
    lessons: (await db.query("SELECT * FROM lessons ORDER BY CASE status WHEN 'candidate' THEN 0 WHEN 'validated' THEN 1 WHEN 'observation' THEN 2 ELSE 3 END, updated_at DESC")).rows,
    outcomes: (await db.query('SELECT * FROM outcome_records ORDER BY observed_at DESC LIMIT 100')).rows })));
  app.post('/api/b/:businessId/learning/analyze', async (req) => { const t = tenantOf(req); return withTenant(t, (db) => analyze(db, t)); });
  app.post('/api/b/:businessId/learning/lessons/:id', async (req) => {
    const t = tenantOf(req); const { id } = parse(idParams, req.params);
    const b = parse(z.object({ status: z.enum(['validated', 'rejected', 'expired']) }), req.body);
    return withTenant(t, async (db) => {
      const r = await db.query('UPDATE lessons SET status = $2, updated_at = now() WHERE id = $1 RETURNING evidence', [id, b.status]); if (!r.rowCount) throw notFound('Lekcija');
      await audit(db, { businessId: t.businessId, ownerId: t.ownerId, actorType: 'owner', actorId: t.ownerId, eventType: `lesson.${b.status}`, subjectId: id });
      return { ok: true, warning: b.status === 'validated' && r.rows[0].evidence?.simulated ? 'Ova lekcija je zasnovana na simuliranim podacima.' : undefined };
    });
  });
}
