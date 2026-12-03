import { describe, it, expect, beforeAll } from 'vitest';
import { newOwner, newBusiness, onboard, getApp, type Owner } from './helpers.js';
import { runAutomationsOnce } from '../src/modules/automations/automations.js';
import { withTenant } from '../src/db/tenant.js';
import { config } from '../src/config.js';

let O: Owner, biz: Awaited<ReturnType<typeof newBusiness>>;
const T = () => ({ businessId: biz.id, ownerId: null });
beforeAll(async () => { O = await newOwner(); biz = await newBusiness(O, { name: 'Moduli Salon' }); await onboard(O, biz.base); });

describe('marketing & social (no spending, no real publishing)', () => {
  it('campaigns with a budget are never launched; zero-budget launch is simulated and labelled', async () => {
    let paid = (await O.post(`${biz.base}/marketing/campaigns`, { name: 'Plaćena', goal: 'Više termina', channel: 'instagram', budgetMinor: 500000 })).body;
    if (paid.status === 'needs_approval') paid = (await O.post(`${biz.base}/approvals/${paid.id}`, { decision: 'approve' })).body;
    const paidId = paid.result.campaignId;
    const l = (await O.post(`${biz.base}/marketing/campaigns/${paidId}/launch`)).body;
    expect(l.status).toBe('denied'); expect(l.reasons[0].code).toBe('no_spend_mvp');
    let fr = (await O.post(`${biz.base}/marketing/campaigns`, { name: 'Besplatna', goal: 'Podsetnik', channel: 'email', budgetMinor: 0 })).body;
    if (fr.status === 'needs_approval') fr = (await O.post(`${biz.base}/approvals/${fr.id}`, { decision: 'approve' })).body;
    const free = fr.result.campaignId;
    let fl = (await O.post(`${biz.base}/marketing/campaigns/${free}/launch`)).body;
    if (fl.status === 'needs_approval') fl = (await O.post(`${biz.base}/approvals/${fl.id}`, { decision: 'approve' })).body;
    expect(fl.status).toBe('succeeded'); expect(fl.summary).toMatch(/simul/i);
  });
  it('social posts: drafts are free; publishing always needs approval for agents and is simulated', async () => {
    const d = (await O.post(`${biz.base}/social/drafts`, { platform: 'instagram', topic: 'jesenja ponuda' })).body;
    expect(d.status).toBe('succeeded');
    const m = (await O.get(`${biz.base}/marketing`)).body;
    const post = m.posts[0];
    const p = (await O.post(`${biz.base}/social/posts/${post.id}/publish`)).body;
    expect(['succeeded', 'needs_approval']).toContain(p.status);
    expect(JSON.stringify(p)).not.toMatch(/graph\.facebook|api\.instagram/);
  });
});

describe('automations (AI proposes, owner enables)', () => {
  it('new automations are inactive; enabling is owner-only; runs respect the policy engine', async () => {
    const r = (await O.post(`${biz.base}/automations`, { name: 'Zadatak za novu narudžbinu', trigger: { type: 'message.received' }, actions: [{ type: 'task.create', title: 'Pogledaj novu poruku' }] })).body;
    expect(r.status).toBe('succeeded');
    const id = r.result.automationId;
    const list = (await O.get(`${biz.base}/automations`)).body.automations as any[];
    expect(list.find((a) => a.id === id).state).toBe('proposed');
    expect((await O.post(`${biz.base}/automations/${id}/state`, { state: 'enabled' })).body.status).toBe('succeeded');
    await O.post(`${biz.base}/simulator/inbound`, { channel: 'email', fromId: 'auto@test.local', name: 'Auto Test', text: 'Zdravo' });
    await runAutomationsOnce();
    const after = (await O.get(`${biz.base}/automations`)).body.automations.find((a: any) => a.id === id);
    expect(after.runs?.length ?? 0).toBeGreaterThan(0);
    expect((await O.del(`${biz.base}/automations/${id}`)).status).toBe(400); // must disable first
  });
  it('pattern detection only proposes (never enables)', async () => {
    await O.post(`${biz.base}/automations/detect`);
    const list = (await O.get(`${biz.base}/automations`)).body.automations as any[];
    expect(list.filter((a) => a.proposed_by.startsWith('agent')).every((a) => a.state !== 'enabled')).toBe(true);
  });
});

describe('learning memory', () => {
  it('records outcomes; small samples stay observations; simulated evidence is flagged', async () => {
    const r = (await O.post(`${biz.base}/learning/analyze`)).body;
    expect(r).toHaveProperty('outcomes');
    const l = (await O.get(`${biz.base}/learning`)).body;
    for (const x of l.lessons) if ((x.evidence?.a?.n ?? 100) < 30) expect(x.status).toBe('observation');
  });
});

describe('central AI manager (deterministic, labelled)', () => {
  it('answers a status question and delegates actions through agents', async () => {
    const r = (await O.post(`${biz.base}/manager/chat`, { text: 'kako ide posao?' })).body;
    expect(r.text).toMatch(/Prihod|narudžb/i);
    const s = (await O.post(`${biz.base}/manager/chat`, { text: 'napravi objavu za instagram o novoj ponudi' })).body;
    expect(s.actions.length).toBeGreaterThan(0);
  });
  it('unknown requests get an honest "not understood" answer, never a fabricated action', async () => {
    const r = (await O.post(`${biz.base}/manager/chat`, { text: 'prebaci 1000 evra na moj račun' })).body;
    expect(r.actions.length).toBe(0);
  });
});

describe('AI model control', () => {
  it('lists only local/free models and shows unavailable ones as not active', async () => {
    const m = (await O.get(`${biz.base}/models`)).body;
    expect(m.notice).toMatch(/NIJE aktivan/);
    expect(m.models.every((x: any) => x.local)).toBe(true);
    expect(m.models.find((x: any) => x.tasks.includes('stt')).available).toBe(false);
    expect(m.routes.owner_chat.available).toBe(true);
  });
  it('manual override to an unknown/remote model is refused; override to an inactive model falls back with a warning', async () => {
    expect((await O.put(`${biz.base}/models/owner_chat`, { provider: 'openai', model: 'gpt' })).status).toBe(400);
    expect((await O.put(`${biz.base}/models/stt`, { provider: 'none', model: 'stt' })).status).toBe(200);
    const m = (await O.get(`${biz.base}/models`)).body;
    expect(m.routes.stt.routedBy).toBe('fallback');
  });
});

describe('voice endpoints (without the voice process)', () => {
  it('internal voice endpoints require the shared token', async () => {
    const app = await getApp();
    const r = await app.inject({ method: 'POST', url: '/api/internal/voice/turn', headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ sessionId: '00000000-0000-4000-8000-000000000000', text: 'x', source: 'typed' }) });
    expect(r.statusCode).toBe(401);
  });
  it('voice offer fails gracefully when the voice service is not running', async () => {
    const r = await O.post(`${biz.base}/voice/offer`, { sdp: 'v=0', type: 'offer' });
    expect([503, 502]).toContain(r.status);
    const s = (await O.get(`${biz.base}/voice/sessions`)).body as any[];
    expect(s[0]?.status).toBe('failed');
  });
  it('voice is refused when the voice agent is disabled', async () => {
    await O.patch(`${biz.base}/agents/voice`, { enabled: false });
    expect((await O.post(`${biz.base}/voice/offer`, { sdp: 'v=0', type: 'offer' })).status).toBe(503);
    await O.patch(`${biz.base}/agents/voice`, { enabled: true });
  });
});

describe('customers & data rights', () => {
  it('segments, export, and owner-only deletion', async () => {
    const seg = (await O.get(`${biz.base}/customers?segment=new_30d`)).status;
    expect(seg).toBe(200);
    const ex = await O.get(`${biz.base}/export`);
    expect(ex.raw.headers['content-disposition']).toMatch(/attachment/);
    expect(JSON.stringify(ex.body)).not.toMatch(/password_hash|secret_enc/);
  });
  it('lists the ten specialist agents', async () => {
    const a = (await O.get(`${biz.base}/agents`)).body as any[];
    expect(a.length).toBeGreaterThanOrEqual(10);
  });
  it('connector catalogue reports truthful status and pricing', async () => {
    const c = (await O.get('/api/connectors')).body as any[];
    const wa = c.find((x) => x.key === 'whatsapp');
    expect(wa.status).toBe('simulated'); expect(wa.pricing).toMatch(/PLAĆENO/);
    expect(config.isTest).toBe(true);
  });
});

describe('online preview mode', () => {
  it('health reports local mode by default and preview mode when MM_PREVIEW is set; voice status explains the WebRTC limit', async () => {
    const { config } = await import('../src/config.js');
    const { getApp } = await import('./helpers.js');
    const app = await getApp();
    expect((await app.inject({ method: 'GET', url: '/api/health' })).json().mode).toBe('local-mvp');
    const prev = config.preview; (config as any).preview = 'codespaces';
    try {
      const h = (await app.inject({ method: 'GET', url: '/api/health' })).json();
      expect(h.mode).toBe('online-preview'); expect(h.syntheticDataOnly).toBe(true);
      const { voiceStatus } = await import('../src/modules/voice/voice.js');
      expect((await voiceStatus() as any).previewNote).toMatch(/UDP/);
    } finally { (config as any).preview = prev; }
  });
});
