# 00 — Project Vision

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Draft — awaiting owner review |
| Source | Master Project Prompt v1.0 (December 2026) |

## Purpose

State what Moj Menadžer is, who it is for and the principles that override convenience. All other documents must be consistent with this one.

## Vision

Moj Menadžer is an **AI operating system for small businesses**, first for the Serbian market. One application lets a business owner understand the state of the business, talk to customers, build and run a website or store, delegate work to specialist AI agents under explicit permissions, verify that work was really done, and learn from outcomes — without the AI ever acting beyond what the owner allowed.

It is not a chatbot, a website builder or an automation tool on its own; those are modules sharing one **business context**, one **permission system**, one **audit trail** and one **connector framework**.

## Target users

| User | MVP? | Description |
|---|---|---|
| Business owner | Yes | The only account holder. Connects services, sets permissions, approves actions |
| Business customer / website visitor | Yes (no account) | Talks to the business through website chat/voice and connected channels |
| Employees | **No** | No accounts in the MVP; architecture leaves room for roles later |

Initial segments: local service businesses (salons, restaurants, repair services, agencies, professional services), small physical-product retailers, small digital-product sellers.

## Product principles (ranked)

1. **Safety and honesty over appearance of intelligence.** Never report success that was not verified. Never act without permission.
2. **The owner is in control.** Every capability can be switched off; a global emergency stop always works.
3. **Privacy by default.** Data minimisation; strict tenant isolation; no training of general models on customer data.
4. **Useful, verified outcomes.** A feature counts only when its underlying function works and is tested.
5. **Serbian first, not Serbian only.** Serbian language and regional defaults, all configurable.
6. **Modular.** Owners enable only what they need; disabling a module never breaks others.
7. **Free and open-source first**, with verified licences; nothing paid without owner approval.

## Success criteria (MVP)

The 25 acceptance criteria in Master Prompt §22, tracked in [`02_MVP_SCOPE.md`](02_MVP_SCOPE.md). The MVP runs **locally with synthetic data and simulated integrations**; no public launch.

## Non-goals (MVP)

- Employee accounts, multi-user roles.
- PSTN telephony (inbound/outbound phone calls).
- Customer login portals for stores.
- Autonomous ad spending.
- Training or fine-tuning a general model on customer data.
- Unofficial automation of social accounts (scraping, session reuse).

## Assumptions

- The owner accepts a local-first MVP demonstrated on a developer machine.
- High-quality AI reasoning in Serbian will most likely require at least one hosted (paid) model in the end; the architecture keeps this a swappable, approval-gated choice.

## Risks

| Risk | Mitigation |
|---|---|
| Scope is very large for an MVP | Phased plan with vertical slices; simulators before real integrations ([`02_MVP_SCOPE.md`](02_MVP_SCOPE.md)) |
| Free Serbian voice/LLM quality may be insufficient | Early measured evaluation; costed paid alternatives prepared for approval |
| Platform APIs (Meta, TikTok, Shopify) change or restrict access | Connector capability manifests; simulators; documented limitations |

## Acceptance criteria for this document

- Owner confirms vision, target users, principles and non-goals.

## Open questions

- See [`20_DECISIONS_AND_OPEN_QUESTIONS.md`](20_DECISIONS_AND_OPEN_QUESTIONS.md) (Q-01 … ).
