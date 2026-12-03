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
