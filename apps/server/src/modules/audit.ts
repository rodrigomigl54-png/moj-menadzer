import { createHash } from 'node:crypto';
import type { Db } from '../db/pool.js';

const SENSITIVE = /pass(word)?|token|secret|card|cvv|authorization|cookie/i;
/** Recursively redact sensitive keys and truncate long strings before audit storage. */
export function redact(v: unknown, depth = 0): unknown {
  if (depth > 5) return '[depth]';
  if (typeof v === 'string') return v.length > 500 ? v.slice(0, 500) + '…' : v;
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => redact(x, depth + 1));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = SENSITIVE.test(k) ? '[redacted]' : redact(x, depth + 1);
    return out;
  }
  return v;
}

export interface AuditInput {
  businessId: string | null; ownerId?: string | null;
  actorType: 'owner' | 'agent' | 'automation' | 'system' | 'visitor'; actorId?: string | null;
  eventType: string; subjectType?: string; subjectId?: string; data?: unknown;
}

/** Append an audit event; per-business hash chain gives tamper evidence. */
export async function audit(db: Db, e: AuditInput) {
  // Serialise chain per business (or per owner for owner-level events) within the transaction.
  const lockKey = e.businessId ?? `owner:${e.ownerId}`;
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lockKey]);
  const prev = await db.query(
    e.businessId
      ? 'SELECT hash FROM audit_events WHERE business_id = $1 ORDER BY id DESC LIMIT 1'
      : 'SELECT hash FROM audit_events WHERE business_id IS NULL AND owner_id = $1 ORDER BY id DESC LIMIT 1',
    [e.businessId ?? e.ownerId]);
  const prevHash: string | null = prev.rows[0]?.hash ?? null;
  const data = JSON.parse(JSON.stringify(redact(e.data ?? {}) ?? {})); // normalise exactly as jsonb will store it (drops undefined)
  const createdAt = new Date().toISOString();
  const hash = chainHash(prevHash, e.eventType, e.subjectType ?? null, e.subjectId ?? null, data, createdAt);
  await db.query(
    `INSERT INTO audit_events(business_id, owner_id, actor_type, actor_id, event_type, subject_type, subject_id, data, prev_hash, hash, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [e.businessId, e.ownerId ?? null, e.actorType, e.actorId ?? null, e.eventType, e.subjectType ?? null, e.subjectId ?? null, JSON.stringify(data), prevHash, hash, createdAt]);
}

/** Canonical JSON (recursively sorted keys). Needed because jsonb does not preserve key order, so the stored
 *  value must hash identically to what was written. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v as object).sort().filter((k) => (v as any)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson((v as any)[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

export function chainHash(prev: string | null, type: string, st: string | null, sid: string | null, data: unknown, at: string) {
  return createHash('sha256').update(canonicalJson([prev, type, st, sid, data, at])).digest('hex');
}

/** Verify the hash chain for the current business (RLS-scoped). */
export async function verifyAuditChain(db: Db, businessId: string) {
  const r = await db.query('SELECT id, event_type, subject_type, subject_id, data, prev_hash, hash, created_at FROM audit_events WHERE business_id = $1 ORDER BY id', [businessId]);
  let prev: string | null = null;
  for (const row of r.rows) {
    const h = chainHash(prev, row.event_type, row.subject_type, row.subject_id, row.data, new Date(row.created_at).toISOString());
    if (row.prev_hash !== prev || row.hash !== h) return { ok: false, brokenAt: row.id, checked: r.rowCount };
    prev = row.hash;
  }
  return { ok: true, checked: r.rowCount };
}
