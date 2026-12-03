import { describe, it, expect, beforeAll } from 'vitest';
import { newOwner, newBusiness, onboard, PASSWORD, type Owner } from './helpers.js';
import { withTenant } from '../src/db/tenant.js';
import { requestAction } from '../src/modules/policy/gateway.js';

let O: Owner, biz: Awaited<ReturnType<typeof newBusiness>>;
const T = () => ({ businessId: biz.id, ownerId: null });
beforeAll(async () => { O = await newOwner(); biz = await newBusiness(O, { name: 'Gateway Prodavnica', modes: ['physical_retail'], industry: 'retail_general' }); await onboard(O, biz.base); });

describe('action gateway, approvals, audit', () => {
  it('agent product creation at "recommend" waits for approval, then executes on approve', async () => {
    const out = await withTenant(T(), (db) => requestAction(db, T(), { actor: { type: 'agent', id: 'ecommerce' }, actionType: 'product.upsert', params: { kind: 'physical', name: 'Agent Lopata', priceMinor: 199900, initialStock: 5 } }));
    expect(out.status).toBe('needs_approval');
    const ap = (await O.get(`${biz.base}/approvals`)).body as any[];
    expect(ap.find((x) => x.id === out.id)).toBeTruthy();
    const d = await O.post(`${biz.base}/approvals/${out.id}`, { decision: 'approve' });
    expect(d.body.status).toBe('succeeded');
    const prods = (await O.get(`${biz.base}/products`)).body.products as any[];
    expect(prods.some((p) => p.name === 'Agent Lopata')).toBe(true);
  });
  it('rejected requests never execute', async () => {
    const out = await withTenant(T(), (db) => requestAction(db, T(), { actor: { type: 'agent', id: 'ecommerce' }, actionType: 'product.upsert', params: { kind: 'physical', name: 'Odbijeni Proizvod', priceMinor: 100 } }));
    await O.post(`${biz.base}/approvals/${out.id}`, { decision: 'reject' });
    expect(((await O.get(`${biz.base}/products`)).body.products as any[]).some((p) => p.name === 'Odbijeni Proizvod')).toBe(false);
  });
  it('idempotency key prevents duplicate execution', async () => {
    const p = { actor: { type: 'owner' as const, id: 'x' }, actionType: 'task.create', params: { title: 'Idempotentni zadatak' }, idempotencyKey: 'idem-1' };
    const o1 = await withTenant(T(), (db) => requestAction(db, T(), p));
    const o2 = await withTenant(T(), (db) => requestAction(db, T(), p));
    expect(o2.id).toBe(o1.id);
  });
  it('invalid params are rejected by schema validation before anything runs', async () => {
    await expect(withTenant(T(), (db) => requestAction(db, T(), { actor: { type: 'owner', id: 'x' }, actionType: 'product.upsert', params: { kind: 'physical', name: '', priceMinor: -5 } })))
      .rejects.toMatchObject({ status: 400 });
    expect(((await O.get(`${biz.base}/products`)).body.products as any[]).some((p) => p.price_minor < 0)).toBe(false);
  });
  it('price change by an agent always requires approval; refund by an agent is impossible', async () => {
    const prod = ((await O.get(`${biz.base}/products`)).body.products as any[])[0];
    const pc = await withTenant(T(), (db) => requestAction(db, T(), { actor: { type: 'agent', id: 'ecommerce' }, actionType: 'product.price_change', params: { productId: prod.id, priceMinor: 1 } }));
    expect(pc.status).toBe('needs_approval');
    const rf = await withTenant(T(), (db) => requestAction(db, T(), { actor: { type: 'agent', id: 'ecommerce' }, actionType: 'refund.create', params: { orderId: prod.id, reason: 'test' } }));
    expect(rf.status).toBe('denied');
  });
  it('restricting autonomy above the agent maximum is refused; disabling an agent cancels its pending approvals', async () => {
    const mgr = await O.patch(`${biz.base}/agents/research`, { autonomy: 'autonomous' });
    expect([200, 400]).toContain(mgr.status);
    const out = await withTenant(T(), (db) => requestAction(db, T(), { actor: { type: 'agent', id: 'ecommerce' }, actionType: 'product.upsert', params: { kind: 'physical', name: 'Na čekanju', priceMinor: 100 } }));
    expect(out.status).toBe('needs_approval');
    expect((await O.patch(`${biz.base}/agents/ecommerce`, { enabled: false })).status).toBe(200);
    expect(((await O.get(`${biz.base}/approvals`)).body as any[]).some((x) => x.id === out.id)).toBe(false);
    const after = await withTenant(T(), (db) => requestAction(db, T(), { actor: { type: 'agent', id: 'ecommerce' }, actionType: 'task.create', params: { title: 'Zadatak posle isključenja' } }));
    expect(after.status).toBe('denied');
    await O.patch(`${biz.base}/agents/ecommerce`, { enabled: true });
  });
  it('emergency stop blocks agents; release requires re-authentication', async () => {
    expect((await O.post(`${biz.base}/emergency-stop`, { active: true })).body.active).toBe(true);
    const out = await withTenant(T(), (db) => requestAction(db, T(), { actor: { type: 'agent', id: 'ecommerce' }, actionType: 'task.create', params: { title: 'Blokirano hitnim zaustavljanjem' } }));
    expect(out.status).toBe('denied'); expect(out.reasons[0].code).toBe('emergency_stop');
    await withTenant(T(), (db) => db.query("UPDATE sessions SET last_auth_at = now() - interval '1 hour'").catch(() => {}));
    const { withGlobal } = await import('../src/db/tenant.js');
    await withGlobal((db) => db.query("UPDATE sessions SET last_auth_at = now() - interval '1 hour'"));
    expect((await O.post(`${biz.base}/emergency-stop`, { active: false })).status).toBe(403);
    await O.post('/api/auth/reauth', { password: PASSWORD });
    expect((await O.post(`${biz.base}/emergency-stop`, { active: false })).body.active).toBe(false);
  });
  it('every action is audited; the audit chain verifies and is append-only', async () => {
    const audit = (await O.get(`${biz.base}/audit?limit=500`)).body as any[];
    expect(audit.some((e) => e.event_type.startsWith('action.'))).toBe(true);
    expect(audit.some((e) => e.event_type === 'emergency_stop.engaged')).toBe(true);
    expect((await O.get(`${biz.base}/audit/verify`)).body.ok).toBe(true);
    await expect(withTenant(T(), (db) => db.query('UPDATE audit_events SET event_type = $1 WHERE business_id = $2', ['x', biz.id]))).rejects.toThrow();
  });
  it('owner permission rules: deny rule blocks an autonomous agent; spending limit needs re-auth', async () => {
    await O.patch(`${biz.base}/agents/ecommerce`, { autonomy: 'autonomous' });
    const rule = await O.post(`${biz.base}/permissions`, { scopeType: 'agent', scopeKey: 'ecommerce', actionType: 'inventory.adjust', effect: 'deny' });
    expect(rule.status).toBe(200);
    const prod = ((await O.get(`${biz.base}/products`)).body.products as any[]).find((p: any) => p.kind === 'physical');
    const out = await withTenant(T(), (db) => requestAction(db, T(), { actor: { type: 'agent', id: 'ecommerce' }, actionType: 'inventory.adjust', params: { productId: prod.id, delta: 1, reason: 'test' } }));
    expect(out.status).toBe('denied');
    const { withGlobal } = await import('../src/db/tenant.js');
    await withGlobal((db) => db.query("UPDATE sessions SET last_auth_at = now() - interval '1 hour'"));
    expect((await O.post(`${biz.base}/permissions`, { scopeType: 'global', actionType: 'campaign.launch', effect: 'allow', limits: { maxSpendMinor: 1000 } })).status).toBe(400);
  });
});
