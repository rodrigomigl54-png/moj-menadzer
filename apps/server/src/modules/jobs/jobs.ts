import type { Db } from '../../db/pool.js';
import { withGlobal, withTenant } from '../../db/tenant.js';
import { randomToken } from '../../lib/crypto.js';
import { audit } from '../audit.js';

/** Durable job queue in Postgres (outbox pattern). Jobs are enqueued in the same transaction as the state change. */
export async function enqueue(db: Db, businessId: string, kind: string, payload: Record<string, unknown>, opts: { runAt?: Date; maxAttempts?: number } = {}) {
  await db.query('INSERT INTO jobs(business_id, kind, payload, run_at, max_attempts) VALUES ($1,$2,$3,coalesce($4, now()),$5)',
    [businessId, kind, JSON.stringify(payload), opts.runAt ?? null, opts.maxAttempts ?? 3]);
}

type Handler = (db: Db, businessId: string, payload: any, attempt: number) => Promise<void>;
const handlers = new Map<string, Handler>();
export function registerJob(kind: string, h: Handler) { handlers.set(kind, h); }

/** A transient failure. `afterRollback` runs after the job's savepoint is rolled back (e.g. to persist a counter that must survive the failure). */
export class RetryableError extends Error {
  constructor(message: string, public afterRollback?: (db: Db) => Promise<unknown>) { super(message); }
}

/** Simulated channel transport: deterministic, controlled by integrations.sim_config ({ failNext: n, offline: bool }). */
registerJob('deliver_message', async (db, businessId, p, attempt) => {
  const m = (await db.query('SELECT m.id, m.delivery_status, v.channel FROM messages m JOIN conversations v ON v.id = m.conversation_id WHERE m.id = $1', [p.messageId])).rows[0];
  if (!m || m.delivery_status !== 'queued') return;
  const b = (await db.query('SELECT emergency_stop FROM businesses WHERE id = $1', [businessId])).rows[0];
  if (b.emergency_stop) { await db.query("UPDATE messages SET delivery_status = 'blocked', error = 'Hitno zaustavljanje' WHERE id = $1", [m.id]); return; }
  const key = m.channel.startsWith('web_') ? 'website' : m.channel;
  const integ = (await db.query('SELECT id, enabled, sim_config FROM integrations WHERE connector_key = $1', [key])).rows[0];
  if (!integ?.enabled) { await db.query("UPDATE messages SET delivery_status = 'blocked', error = 'Integracija isključena' WHERE id = $1", [m.id]); return; }
  const sim = integ.sim_config ?? {};
  if (sim.offline || (sim.failNext ?? 0) > 0) {
    const consume = (sim.failNext ?? 0) > 0 && !sim.offline
      ? (d: Db) => d.query("UPDATE integrations SET sim_config = jsonb_set(sim_config, '{failNext}', to_jsonb(($2)::int)) WHERE id = $1", [integ.id, sim.failNext - 1])
      : undefined;
    throw new RetryableError(`Simulator kanala ${key}: ${sim.offline ? 'kanal nedostupan' : 'privremena greška (simulirana)'}`, consume);
  }
  await db.query("UPDATE messages SET delivery_status = 'delivered', external_id = $2, error = NULL WHERE id = $1", [m.id, `sim_${key}_${randomToken(8)}`]);
});

/** Claim and run due jobs. Returns count processed. Used by the worker loop and by tests (deterministic). */
export async function runJobsOnce(limit = 20): Promise<number> {
  const jobs = await withGlobal(async (db) => (await db.query('SELECT * FROM sys_claim_jobs($1)', [limit])).rows);
  for (const j of jobs) {
    await withTenant({ businessId: j.business_id }, async (db) => {
      const h = handlers.get(j.kind);
      await db.query('SAVEPOINT job');
      try {
        if (!h) throw new Error(`Nepoznat posao: ${j.kind}`);
        await h(db, j.business_id, j.payload, j.attempts);
        await db.query('RELEASE SAVEPOINT job');
        await db.query("UPDATE jobs SET status = 'done', last_error = NULL WHERE id = $1", [j.id]);
      } catch (e) {
        await db.query('ROLLBACK TO SAVEPOINT job');
        if (e instanceof RetryableError && e.afterRollback) await e.afterRollback(db);
        const msg = (e as Error).message.slice(0, 500);
        const dead = j.attempts >= j.max_attempts || !(e instanceof RetryableError);
        if (dead) {
          await db.query("UPDATE jobs SET status = 'dead', last_error = $2 WHERE id = $1", [j.id, msg]);
          if (j.kind === 'deliver_message') await db.query("UPDATE messages SET delivery_status = 'failed', error = $2 WHERE id = $1", [j.payload.messageId, msg]);
          await db.query("INSERT INTO tasks(business_id, kind, title, detail, severity, ref_type, ref_id) VALUES ($1,'failure',$2,$3,'warning','job',$4)",
            [j.business_id, j.kind === 'deliver_message' ? 'Poruka nije isporučena' : `Posao nije uspeo: ${j.kind}`, msg, j.id]);
          await audit(db, { businessId: j.business_id, actorType: 'system', actorId: 'worker', eventType: 'job.dead', subjectType: 'job', subjectId: j.id, data: { kind: j.kind, error: msg } });
        } else {
          // Exponential backoff: 2^attempt seconds (tests can force run_at).
          await db.query("UPDATE jobs SET status = 'queued', last_error = $2, run_at = now() + make_interval(secs => $3) WHERE id = $1", [j.id, msg, 2 ** j.attempts]);
        }
      }
    });
  }
  return jobs.length;
}

let timer: NodeJS.Timeout | null = null;
export function startWorker(intervalMs = 1000, extra: (() => Promise<void>)[] = []) {
  let busy = false;
  timer = setInterval(async () => {
    if (busy) return; busy = true;
    try { await runJobsOnce(); for (const f of extra) await f(); } catch (e) { console.error('[worker]', (e as Error).message); } finally { busy = false; }
  }, intervalMs);
}
export function stopWorker() { if (timer) clearInterval(timer); timer = null; }
