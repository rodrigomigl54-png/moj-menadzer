# 08 — Permission & Policy System

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Proposed — foundational, built in Phase 3 |

## Purpose

Specify the central authorisation layer that every consequential action must pass (Master Prompt §7, §16).

## 1. Principles

1. **Default deny.** No rule → deny.
2. **Deterministic.** The policy engine is pure TypeScript code; no LLM participates in a decision.
3. **Least privilege.** Agents and integrations get only the action types they need.
4. **Specific beats general.** A general "allow messaging" is never read as unlimited; limits always apply.
5. **Agents cannot change policy.** Policy-changing endpoints require an owner session with recent re-authentication.
6. **Everything audited.** Every evaluation (inputs summary, decision, reasons) is an audit event.

## 2. Model

```
ActionRequest {
  businessId, actor: {type: agent|owner|automation|system, id},
  actionType: "message.send" | "site.publish" | ...,
  params, idempotencyKey, derivedFromUntrusted: boolean,
  estimatedCost?: Money, recipients?: n, riskLevel (computed)
}

Decision = { effect: "allow" | "require_approval" | "deny", reasons: Reason[], limitsConsumed }
```

### Evaluation order (first deny wins)

1. Global emergency stop → deny all (except owner read-only).
2. Tenant check (actor belongs to business).
3. Actor enabled? (agent / automation / integration kill switches).
4. Action type registered and allowed for actor (allow-list).
5. **Hard rules** (non-configurable in MVP): e.g. `refund.create`, `payment.configure`, `site.publish`, `domain.*`, `ads.budget.*`, `customer.bulk_delete`, any action with `estimatedCost > 0` → at least `require_approval`; actions referencing other tenants → deny.
6. Owner `permission_rules` (deny > approval > allow; most specific scope first).
7. Autonomy level: observe → deny actions; recommend → require_approval; autonomous → continue.
8. Limits: spending, message counts per period, automation runs, time windows (quiet hours), conditions.
9. Domain-specific checks (e.g. consent engine for messages — [`15_SOCIAL_COMMUNICATION.md`](15_SOCIAL_COMMUNICATION.md)).
10. `derivedFromUntrusted` + consequential → raise to `require_approval`.

## 3. Approvals

- Approval item shows: what, why (agent rationale), exact parameters/preview, policy reasons, risks, cost.
- Owner can approve, reject, modify (modified params re-evaluated by policy), or cancel.
- Approvals expire (default 72 h) → `cancelled`.
- Approval of a high-risk action requires recent authentication (≤ 15 min).

## 4. Execution guarantees

- Idempotency key per ActionRequest; executor refuses duplicates.
- Re-check policy immediately before execution (state may have changed, e.g. emergency stop pressed after approval).
- Verification step mandatory where the target system allows read-back.
- Rollback handlers registered per action type where possible (e.g. unpublish → previous version).

## 5. Controls in UI

Global stop (always visible), per-agent toggles and autonomy, per-integration enable/revoke, per-automation pause/disable, rules editor with plain-Serbian previews ("Agent za komunikaciju sme da šalje podsetnike o terminima, najviše 50 dnevno, od 9 do 20h, samo klijentima koji su dali saglasnost").

## Risks

| Risk | Mitigation |
|---|---|
| Rules too complex for owners | Presets per business mode; plain-language preview; safe defaults |
| Approval fatigue | Batch approvals for identical low-risk actions; owner can raise autonomy with limits |

## Acceptance criteria

- Property-based tests: no combination of owner rules allows a hard-rule action without approval.
- Emergency stop blocks execution within one policy evaluation (tested with in-flight jobs).
- 100 % of executed actions have a matching allow/approval audit event.

## Open questions

- Q-13 default limits per business mode (proposal in Phase 2).
