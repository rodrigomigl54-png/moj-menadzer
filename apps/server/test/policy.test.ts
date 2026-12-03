import { describe, it, expect } from 'vitest';
import { evaluate, type PolicyContext } from '../src/modules/policy/engine.js';

const agent = (over: Partial<NonNullable<PolicyContext['agent']>> = {}): PolicyContext['agent'] =>
  ({ enabled: true, autonomy: 'autonomous', definitionActions: ['message.send', 'product.upsert', 'product.price_change', 'site.publish', 'task.create', 'site.patch', 'refund.create'], allowedActions: null, ...over });
const ctx = (over: Partial<PolicyContext> = {}): PolicyContext => ({ emergencyStop: false, actor: { type: 'agent', id: 'ecommerce' }, agent: agent(), rules: [], usageToday: 0, ...over });
const owner = (over: Partial<PolicyContext> = {}) => ctx({ actor: { type: 'owner', id: 'o1' }, agent: undefined, ...over });

describe('policy engine (deterministic, default-deny)', () => {
  it('denies unknown action types', () => {
    expect(evaluate('bank.transfer', owner()).effect).toBe('deny');
  });
  it('emergency stop blocks agents and external owner actions, not internal owner actions', () => {
    expect(evaluate('product.upsert', ctx({ emergencyStop: true })).reasons[0].code).toBe('emergency_stop');
    expect(evaluate('site.publish', owner({ emergencyStop: true })).effect).toBe('deny');
    expect(evaluate('product.upsert', owner({ emergencyStop: true })).effect).toBe('allow');
  });
  it('owner-only actions can never be executed by an agent, even after approval', () => {
    const d = evaluate('refund.create', ctx({ approved: true }));
    expect(d.effect).toBe('deny'); expect(d.reasons[0].code).toBe('owner_only');
  });
  it('critical owner actions require recent re-authentication', () => {
    expect(evaluate('refund.create', owner()).reasons[0].code).toBe('reauth_required');
    expect(evaluate('refund.create', owner({ recentAuth: true })).effect).toBe('allow');
  });
  it('agents are limited to their definition scope, enable flag and owner restrictions', () => {
    expect(evaluate('campaign.launch', ctx()).reasons[0].code).toBe('agent_scope');
    expect(evaluate('product.upsert', ctx({ agent: agent({ enabled: false }) })).reasons[0].code).toBe('agent_disabled');
    expect(evaluate('product.upsert', ctx({ agent: agent({ allowedActions: ['task.create'] }) })).reasons[0].code).toBe('agent_restricted');
  });
  it('autonomy levels: observe → only reports; recommend → drafts allowed, the rest needs approval; autonomous → allowed within limits', () => {
    expect(evaluate('product.upsert', ctx({ agent: agent({ autonomy: 'observe' }) })).effect).toBe('deny');
    expect(evaluate('task.create', ctx({ agent: agent({ autonomy: 'observe' }) })).effect).toBe('allow');
    expect(evaluate('site.patch', ctx({ agent: agent({ autonomy: 'recommend' }) })).effect).toBe('allow');
    expect(evaluate('product.upsert', ctx({ agent: agent({ autonomy: 'recommend' }) })).effect).toBe('require_approval');
    expect(evaluate('product.upsert', ctx()).effect).toBe('allow');
  });
  it('hard-approval actions need approval even for autonomous agents; approval then allows', () => {
    expect(evaluate('product.price_change', ctx()).effect).toBe('require_approval');
    expect(evaluate('site.publish', ctx()).effect).toBe('require_approval');
    expect(evaluate('product.price_change', ctx({ approved: true })).effect).toBe('allow');
  });
  it('approval does not bypass hard denials (emergency stop, domain denial, disabled agent)', () => {
    expect(evaluate('message.send', ctx({ approved: true, emergencyStop: true })).effect).toBe('deny');
    expect(evaluate('message.send', ctx({ approved: true, domain: { deny: [{ code: 'no_consent', message: 'x' }] } })).effect).toBe('deny');
    expect(evaluate('message.send', ctx({ approved: true, agent: agent({ enabled: false }) })).effect).toBe('deny');
  });
  it('spending: default cap is 0 → any cost needs approval; owner rule can raise the cap', () => {
    expect(evaluate('product.upsert', ctx({ costMinor: 100 })).reasons[0].code).toBe('spend_limit');
    const rules = [{ scopeType: 'global' as const, scopeKey: null, actionType: 'product.upsert', effect: 'allow' as const, limits: { maxSpendMinor: 500 }, active: true }];
    expect(evaluate('product.upsert', ctx({ costMinor: 100, rules })).effect).toBe('allow');
  });
  it('owner rules: deny wins for agents; daily limits enforced; inactive rules ignored', () => {
    const deny = { scopeType: 'agent' as const, scopeKey: 'ecommerce', actionType: 'product.*', effect: 'deny' as const, limits: {}, active: true };
    expect(evaluate('product.upsert', ctx({ rules: [deny] })).reasons[0].code).toBe('rule_deny');
    expect(evaluate('product.upsert', ctx({ rules: [{ ...deny, active: false }] })).effect).toBe('allow');
    expect(evaluate('product.upsert', owner({ rules: [deny] })).effect).toBe('allow');
    const lim = { scopeType: 'global' as const, scopeKey: null, actionType: 'message.send', effect: 'allow' as const, limits: { maxPerDay: 3 }, active: true };
    expect(evaluate('message.send', ctx({ rules: [lim], usageToday: 3 })).reasons[0].code).toBe('limit_daily');
    expect(evaluate('message.send', ctx({ rules: [lim], usageToday: 2 })).effect).toBe('allow');
  });
  it('untrusted origin and quiet hours require approval for consequential actions', () => {
    expect(evaluate('message.send', ctx({ derivedFromUntrusted: true })).reasons[0].code).toBe('untrusted_source');
    expect(evaluate('task.create', ctx({ derivedFromUntrusted: true })).effect).toBe('allow');
    expect(evaluate('message.send', ctx({ quietHours: true })).reasons.map((r) => r.code)).toContain('quiet_hours');
  });
  it('integration gate denies disabled or missing channels', () => {
    expect(evaluate('message.send', ctx({ integration: { key: 'whatsapp', enabled: false, exists: true } })).reasons[0].code).toBe('integration_disabled');
    expect(evaluate('message.send', ctx({ integration: { key: 'whatsapp', enabled: true, exists: false } })).reasons[0].code).toBe('integration_missing');
  });
  it('visitors and system processes have a minimal allow-list', () => {
    expect(evaluate('inquiry.create', ctx({ actor: { type: 'visitor', id: 'v' }, agent: undefined })).effect).toBe('allow');
    expect(evaluate('message.send', ctx({ actor: { type: 'visitor', id: 'v' }, agent: undefined })).effect).toBe('deny');
    expect(evaluate('product.upsert', ctx({ actor: { type: 'system', id: 's' }, agent: undefined })).effect).toBe('deny');
  });
  it('automations act only when enabled by the owner', () => {
    expect(evaluate('task.create', ctx({ actor: { type: 'automation', id: 'a' }, agent: undefined, automation: { state: 'proposed' } })).effect).toBe('deny');
    expect(evaluate('task.create', ctx({ actor: { type: 'automation', id: 'a' }, agent: undefined, automation: { state: 'enabled' } })).effect).toBe('allow');
  });
  it('is deterministic', () => {
    const c = ctx({ quietHours: true });
    expect(JSON.stringify(evaluate('message.send', c))).toBe(JSON.stringify(evaluate('message.send', c)));
  });
});
