import { describe, it, expect, beforeAll } from 'vitest';
import { newOwner, newBusiness, onboard, type Owner } from './helpers.js';
import { appPool } from '../src/db/pool.js';
import { withTenant } from '../src/db/tenant.js';

let A: Owner, B: Owner, a: Awaited<ReturnType<typeof newBusiness>>, b: Awaited<ReturnType<typeof newBusiness>>;
beforeAll(async () => {
  A = await newOwner(); B = await newOwner();
  a = await newBusiness(A, { name: 'Tenant A Salon' }); b = await newBusiness(B, { name: 'Tenant B Prodavnica', modes: ['physical_retail'], industry: 'retail_general' });
  await onboard(A, a.base);
  await A.post(`${a.base}/customers`, { name: 'Kupac Samo A', email: 'kupac-a@test.local' });
});

describe('tenant isolation', () => {
  it('owner B cannot read or modify owner A business through the API (404, no existence leak)', async () => {
    for (const p of ['', '/brain/facts', '/customers', '/inbox', '/orders', '/audit', '/agents', '/sites'])
      expect((await B.get(`${a.base}${p}`)).status).toBe(404);
    expect((await B.patch(a.base, { name: 'Preuzet' })).status).toBe(404);
    expect((await B.post(`${a.base}/emergency-stop`, { active: true })).status).toBe(404);
    expect((await B.post(`${a.base}/brain/facts`, { category: 'identity', key: 'x', value: { text: 'x' } })).status).toBe(404);
  });
  it('business lists are scoped to the owner', async () => {
    const list = (await B.get('/api/businesses')).body as any[];
    expect(list.map((x) => x.id)).not.toContain(a.id);
  });
  it('Postgres RLS: the app role sees nothing without a tenant context', async () => {
    const c = await appPool.connect();
    try {
      await c.query('BEGIN');
      for (const t of ['brain_facts', 'customers', 'action_requests', 'products', 'orders', 'messages'])
        expect((await c.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n).toBe(0);
      await c.query('ROLLBACK');
    } finally { c.release(); }
  });
  it('Postgres RLS: tenant B context cannot see or write tenant A rows', async () => {
    const seen = await withTenant({ businessId: b.id }, async (db) => (await db.query("SELECT count(*)::int AS n FROM customers WHERE name = 'Kupac Samo A'")).rows[0].n);
    expect(seen).toBe(0);
    await expect(withTenant({ businessId: b.id }, (db) => db.query("INSERT INTO customers(business_id, name) VALUES ($1, 'Ubacen')", [a.id]))).rejects.toThrow(/row-level security/);
  });
  it('Business Brain knowledge never crosses businesses', async () => {
    const factsB = (await B.get(`${b.base}/brain/facts`)).body as any[];
    expect(factsB.some((f) => JSON.stringify(f.value).includes('Šišanje'))).toBe(false);
  });
});

describe('database security posture (security audit regression)', () => {
  it('every business-scoped table has RLS + a policy; only the 4 documented global tables lack RLS; app role cannot bypass RLS', async () => {
    const { withGlobal } = await import('../src/db/tenant.js');
    const rows = await withGlobal(async (db) => (await db.query(`
      SELECT c.relname AS t, c.relrowsecurity AS rls, (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies,
             EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'business_id' AND NOT a.attisdropped) AS scoped
      FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace`)).rows);
    expect(rows.length).toBeGreaterThanOrEqual(50);
    for (const r of rows.filter((x: any) => x.scoped)) { expect(r.rls, r.t).toBe(true); expect(r.policies, r.t).toBeGreaterThan(0); }
    expect(rows.filter((x: any) => !x.rls).map((x: any) => x.t).sort()).toEqual(['industry_knowledge', 'owners', 'schema_migrations', 'sessions']);
    expect(rows.find((x: any) => x.t === 'businesses').rls).toBe(true);
    const role = await withGlobal(async (db) => (await db.query("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user")).rows[0]);
    expect(role).toEqual({ rolsuper: false, rolbypassrls: false });
    const priv = await withGlobal(async (db) => (await db.query(`SELECT has_table_privilege(current_user, 'schema_migrations', 'SELECT') s, has_table_privilege(current_user, 'schema_migrations', 'INSERT') i,
      has_table_privilege(current_user, 'industry_knowledge', 'INSERT') k, has_table_privilege(current_user, 'audit_events', 'UPDATE') au, has_table_privilege(current_user, 'audit_events', 'DELETE') ad`)).rows[0]);
    expect(priv).toEqual({ s: false, i: false, k: false, au: false, ad: false });
  });
  it('a tenant context cannot read or write another business even with a forged business_id in the query', async () => {
    const { withTenant } = await import('../src/db/tenant.js');
    const { newOwner, newBusiness } = await import('./helpers.js');
    const A = await newOwner(); const a = await newBusiness(A, { name: 'RLS A', modes: ['service'], industry: 'beauty' });
    const B = await newOwner(); const b = await newBusiness(B, { name: 'RLS B', modes: ['service'], industry: 'beauty' });
    const seen = await withTenant({ businessId: a.id }, async (db) => (await db.query('SELECT count(*)::int n FROM customers WHERE business_id = $1', [b.id])).rows[0].n);
    expect(seen).toBe(0);
    await expect(withTenant({ businessId: a.id }, (db) => db.query("INSERT INTO tasks(business_id, kind, title) VALUES ($1, 'todo', 'ubačeno u tuđi biznis')", [b.id]))).rejects.toThrow(/row-level security/);
    const aId = (await A.get('/api/auth/me')).body.id as string; expect(aId).toBeTruthy();
    await expect(withTenant({ businessId: b.id, ownerId: aId }, async () => 1)).rejects.toMatchObject({ status: 404 });
  });
});
