import { ACTIONS, isKnownAction, type Risk } from './actions.js';

export type Effect = 'allow' | 'require_approval' | 'deny';
export type Autonomy = 'observe' | 'recommend' | 'autonomous';
export type ActorType = 'owner' | 'agent' | 'automation' | 'system' | 'visitor';
export interface Reason { code: string; message: string }
export interface Decision { effect: Effect; reasons: Reason[]; risk: Risk }

export interface PolicyRule {
  scopeType: 'global' | 'agent' | 'integration' | 'automation'; scopeKey: string | null;
  actionType: string; effect: Effect; limits: { maxPerDay?: number; maxSpendMinor?: number }; active: boolean;
}
export interface PolicyContext {
  emergencyStop: boolean;
  actor: { type: ActorType; id: string };
  agent?: { enabled: boolean; autonomy: Autonomy; definitionActions: string[]; allowedActions: string[] | null; limits?: { maxPerDay?: number } };
  automation?: { state: string };
  integration?: { key: string; enabled: boolean; exists: boolean };
  rules: PolicyRule[];
  usageToday: number;              // executed requests of this action type by this actor today
  costMinor?: number;              // estimated spend of the action
  quietHours?: boolean;            // current time inside business quiet hours
  approved?: boolean;              // evaluation after explicit owner approval
  recentAuth?: boolean;            // owner re-authenticated recently
  derivedFromUntrusted?: boolean;
  domain?: { deny?: Reason[]; requireApproval?: Reason[] };  // e.g. consent engine, quality gates
}

const VISITOR_ACTIONS = new Set(['inquiry.create']);
const SYSTEM_ACTIONS = new Set(['task.create', 'lesson.record', 'inquiry.create']);

const R = (code: string, message: string): Reason => ({ code, message });

function matches(rule: PolicyRule, ctx: PolicyContext, actionType: string) {
  if (!rule.active) return false;
  if (rule.actionType !== '*' && rule.actionType !== actionType && !(rule.actionType.endsWith('.*') && actionType.startsWith(rule.actionType.slice(0, -1)))) return false;
  switch (rule.scopeType) {
    case 'global': return true;
    case 'agent': return ctx.actor.type === 'agent' && rule.scopeKey === ctx.actor.id;
    case 'automation': return ctx.actor.type === 'automation' && rule.scopeKey === ctx.actor.id;
    case 'integration': return !!ctx.integration && rule.scopeKey === ctx.integration.key;
  }
}

/**
 * Deterministic, default-deny policy evaluation. No model participates.
 * Order: hard denials → owner rules/limits → owner/approval shortcuts → approval requirements → autonomy.
 */
export function evaluate(actionType: string, ctx: PolicyContext): Decision {
  if (!isKnownAction(actionType)) return { effect: 'deny', risk: 'critical', reasons: [R('unknown_action', `Nepoznata radnja "${actionType}" — podrazumevano odbijeno.`)] };
  const def = ACTIONS[actionType];
  const risk = def.risk;
  const deny = (...reasons: Reason[]): Decision => ({ effect: 'deny', reasons, risk });
  const approval = (...reasons: Reason[]): Decision => ({ effect: 'require_approval', reasons, risk });
  const allow = (...reasons: Reason[]): Decision => ({ effect: 'allow', reasons, risk });
  const { actor } = ctx;

  // 1. Emergency stop
  if (ctx.emergencyStop && (actor.type !== 'owner' || def.external))
    return deny(R('emergency_stop', 'Aktivno je hitno zaustavljanje — AI agenti, automatizacije i spoljne radnje su blokirani.'));

  // 2. Actor eligibility
  if (actor.type === 'visitor' && !VISITOR_ACTIONS.has(actionType)) return deny(R('visitor_forbidden', 'Posetilac sajta ne može da pokrene ovu radnju.'));
  if (actor.type === 'system' && !SYSTEM_ACTIONS.has(actionType)) return deny(R('system_forbidden', 'Sistemski proces nema ovu dozvolu.'));
  if (def.ownerOnly && actor.type !== 'owner') return deny(R('owner_only', `"${def.sr}" može da izvrši samo vlasnik lično.`));
  if (actor.type === 'agent') {
    if (!ctx.agent) return deny(R('agent_unknown', 'Agent nije registrovan.'));
    if (!ctx.agent.definitionActions.includes(actionType)) return deny(R('agent_scope', `Ovaj agent nema radnju "${def.sr}" u svom opsegu.`));
    if (!ctx.agent.enabled) return deny(R('agent_disabled', 'Agent je isključen.'));
    if (ctx.agent.allowedActions && !ctx.agent.allowedActions.includes(actionType)) return deny(R('agent_restricted', `Vlasnik je ograničio agenta — "${def.sr}" nije dozvoljeno.`));
  }
  if (actor.type === 'automation' && ctx.automation?.state !== 'enabled') return deny(R('automation_inactive', 'Automatizacija nije aktivna.'));

  // 3. Integration gate
  if (def.integrationParam && ctx.integration) {
    if (!ctx.integration.exists) return deny(R('integration_missing', `Kanal "${ctx.integration.key}" nije povezan.`));
    if (!ctx.integration.enabled) return deny(R('integration_disabled', `Integracija "${ctx.integration.key}" je isključena.`));
  }

  // 4. Domain checks (consent, platform rules, quality gates)
  if (ctx.domain?.deny?.length) return deny(...ctx.domain.deny);

  // 5. Owner rules: deny
  const applicable = ctx.rules.filter((r) => matches(r, ctx, actionType));
  const denyRule = applicable.find((r) => r.effect === 'deny');
  if (denyRule && actor.type !== 'owner') return deny(R('rule_deny', 'Pravilo vlasnika zabranjuje ovu radnju.'));

  // 6. Limits (owner rules + agent limits)
  if (actor.type !== 'owner') {
    const limits = [...applicable.map((r) => r.limits?.maxPerDay), ctx.agent?.limits?.maxPerDay].filter((x): x is number => typeof x === 'number');
    const maxPerDay = limits.length ? Math.min(...limits) : undefined;
    if (maxPerDay !== undefined && ctx.usageToday >= maxPerDay) return deny(R('limit_daily', `Dnevni limit (${maxPerDay}) za ovu radnju je dostignut.`));
    const spend = ctx.costMinor ?? 0;
    if (spend > 0) {
      const caps = applicable.map((r) => r.limits?.maxSpendMinor).filter((x): x is number => typeof x === 'number');
      const cap = caps.length ? Math.min(...caps) : 0;
      if (spend > cap) return approval(R('spend_limit', 'Radnja podrazumeva trošak iznad odobrenog limita (podrazumevano 0).'));
    }
  }

  // 7. Owner acting directly
  if (actor.type === 'owner') {
    if (risk === 'critical' && !ctx.recentAuth) return deny(R('reauth_required', 'Za ovu radnju potrebna je ponovna potvrda lozinke.'));
    return allow(R('owner_direct', 'Vlasnik je lično pokrenuo radnju.'));
  }

  // 8. After explicit owner approval (all hard denials above were re-checked)
  if (ctx.approved) return allow(R('owner_approved', 'Vlasnik je odobrio radnju.'));

  // 9. Approval requirements
  const needs: Reason[] = [];
  if (def.hardApproval) needs.push(R('hard_approval', `"${def.sr}" uvek zahteva odobrenje vlasnika.`));
  if (ctx.derivedFromUntrusted && !def.nonConsequential) needs.push(R('untrusted_source', 'Radnja je nastala iz spoljnog (nepouzdanog) sadržaja — potrebna je provera vlasnika.'));
  if (ctx.quietHours && def.category === 'communication') needs.push(R('quiet_hours', 'Tihi sati — slanje zahteva odobrenje.'));
  if (ctx.domain?.requireApproval?.length) needs.push(...ctx.domain.requireApproval);
  if (applicable.some((r) => r.effect === 'require_approval')) needs.push(R('rule_approval', 'Pravilo vlasnika traži odobrenje.'));
  if (needs.length) return approval(...needs);

  // 10. Autonomy level
  if (actor.type === 'agent') {
    const a = ctx.agent!.autonomy;
    if (a === 'observe') return actionType === 'task.create' ? allow(R('observe_report', 'Agent u režimu posmatranja sme samo da izveštava.')) : deny(R('autonomy_observe', 'Agent je u režimu „Posmatraj“ — ne izvršava radnje.'));
    if (a === 'recommend') return def.nonConsequential ? allow(R('recommend_draft', 'Nacrt/predlog je dozvoljen u režimu „Preporuči“.')) : approval(R('autonomy_recommend', 'Agent je u režimu „Preporuči“ — vlasnik odlučuje.'));
    const allowRule = applicable.some((r) => r.effect === 'allow');
    if (!def.nonConsequential && !allowRule && risk !== 'low' && risk !== 'medium') return approval(R('autonomy_high_risk', 'Visokorizična radnja zahteva odobrenje i u autonomnom režimu.'));
    return allow(R('autonomous_within_limits', 'Autonomno, u okviru odobrenih ograničenja.'));
  }
  if (actor.type === 'automation') return allow(R('automation_enabled', 'Automatizacija koju je vlasnik aktivirao, u okviru ograničenja.'));
  return allow(R('system_internal', 'Interna sistemska radnja.'));
}
