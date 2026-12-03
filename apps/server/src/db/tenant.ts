import { appPool, type Db } from './pool.js';
import { notFound } from '../lib/errors.js';

/**
 * Runs fn in a transaction with RLS context set. business_id scopes all tenant
 * tables; owner_id scopes the businesses table and owner-level audit events.
 */
export async function withTenant<T>(ctx: { businessId: string; ownerId?: string | null }, fn: (db: Db) => Promise<T>): Promise<T> {
  const c = await appPool.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.business_id', $1, true), set_config('app.owner_id', $2, true)", [ctx.businessId, ctx.ownerId ?? '']);
    if (ctx.ownerId) {
      // The business must belong to this owner; otherwise behave as not found (no existence leak).
      const r = await c.query('SELECT 1 FROM businesses WHERE id = $1 AND owner_id = $2', [ctx.businessId, ctx.ownerId]);
      if (!r.rowCount) throw notFound('Biznis');
    }
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { c.release(); }
}

/** Transaction scoped to an owner only (no business): businesses list/create, owner audit. */
export async function withOwner<T>(ownerId: string, fn: (db: Db) => Promise<T>): Promise<T> {
  const c = await appPool.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.owner_id', $1, true), set_config('app.business_id', '', true)", [ownerId]);
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

/** Global (no tenant) transaction — only for owners/sessions and SECURITY DEFINER lookups. */
export async function withGlobal<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const c = await appPool.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.owner_id', '', true), set_config('app.business_id', '', true)");
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}
