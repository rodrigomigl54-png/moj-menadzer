# 02 — MVP Scope & Phased Roadmap

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Draft — awaiting owner review |

## Purpose

Define what the MVP contains, what is simulated, and in what order it is built. Map every Master Prompt §22 acceptance criterion to a phase and a verification method.

## 1. MVP boundary

**In:** everything in [`01_PRODUCT_REQUIREMENTS.md`](01_PRODUCT_REQUIREMENTS.md) marked M, running locally, synthetic data.

**Simulated in MVP (same interface as real connector):** WhatsApp, Instagram, Facebook, TikTok, Shopify (until a dev store is approved), payment provider, hosting/domain providers, ad platforms.

**Real but local in MVP:** PostgreSQL, LiveKit server (Docker), STT/TTS (local models, once licence-verified), email via a local SMTP/IMAP test server (e.g. Mailpit — licence to verify), local static hosting for "published" sites.

**Out:** employee accounts, PSTN, customer accounts in stores, autonomous ad spend, public deployment.

## 2. Phases

| Phase | Content | Exit criteria |
|---|---|---|
| 0 | Inspection | Report delivered ✅ |
| 1 | Documentation (this set) | Owner review ✅ (pending) |
| 2 | Architecture & design approval: finalise ADRs, DB schema v1, UI wireframes, decisions in doc 20 | Owner approval of D-01…D-12 |
| 3 | Foundation: monorepo, CI, Postgres + migrations + RLS, auth, business profiles, tenancy, navigation shell, theme, i18n, policy engine, audit log, config, emergency stop | Tenant-isolation and policy test suites green |
| 4 | Core AI: model abstraction + mock provider + local provider, AI Manager, agent framework, Business Brain + onboarding, Customer Manager, Task & Approval Center, Learning Memory (data model + workflow) | AI evaluation suite (scripted scenarios) green with mock provider; real-model evaluation report |
| 5 | Website Builder & e-commerce: site document model, component library, design-token generator, proposal generation, conversational editing, preview, versions/rollback, local publishing, store (products, inventory, shipping, orders, simulated payments, digital delivery), Shopify connector (sim + dev store if approved) | Generated sites for 3 categories pass a11y/SEO/perf gates; e-commerce adversarial tests green |
| 6 | Voice & communication: LiveKit, voice agent worker, STT/TTS evaluation & integration, app voice, website voice widget, unified inbox, email connector, social simulators, consent engine | Serbian STT/TTS thresholds met or explicitly reported as not met; communication policy tests green |
| 7 | Automation & learning: automation engine, proposals, autonomous execution within limits, outcome tracking, lesson validation, reports | Automation and learning test suites green |
| 8 | Integration & hardening: end-to-end flows, chaos/reliability tests, security review | All suites green; issues documented |
| 9 | Local MVP acceptance demo | §22 checklist reviewed with owner |

Work inside phases is organised as **vertical slices** (UI → API → domain → DB → tests) so each slice is demonstrable.

## 3. Acceptance criteria mapping (Master Prompt §22)

| # | Criterion | Phase | Verification |
|---|---|---|---|
| 1 | Create/manage business profile | 3 | E2E test |
| 2 | Complete onboarding | 4 | E2E + AI scenario tests |
| 3 | AI uses confirmed business info | 4 | AI eval: answers cite confirmed facts only |
| 4 | Communicate with AI Manager | 4 | E2E |
| 5 | Select models, review recommendations | 4 | E2E + unit |
| 6 | Control agents and permissions | 3–4 | Policy tests + E2E |
| 7 | Unified Inbox with simulated integrations | 6 | E2E with simulators |
| 8 | Manage customer records | 4 | E2E |
| 9 | Personalised sites for 3 categories | 5 | Generation suite + human review checklist |
| 10 | Compare design proposals | 5 | E2E |
| 11 | Edit websites through conversation | 5 | Edit-scenario suite (diff limited to targeted components) |
| 12 | Preview changes | 5 | E2E |
| 13 | Restore previous versions | 5 | E2E + unit |
| 14 | E-commerce with test payments / simulation | 5 | Integration + adversarial tests |
| 15 | Shopify implemented or documented incomplete | 5 | Connector tests / status doc |
| 16 | WebRTC voice in app | 6 | Automated audio-loop test + manual test |
| 17 | Website voice interface | 6 | Same |
| 18 | Serbian speech to tested standard | 6 | WER/MOS evaluation report |
| 19 | Respects communication permissions & consent | 6 | Consent engine tests |
| 20 | Suggests automations without activating | 7 | Unit + E2E |
| 21 | Learning Memory records and validates lessons | 7 | Unit + scenario tests |
| 22 | Inspect/delete business knowledge | 4 | E2E incl. index purge check |
| 23 | Security and tenant-isolation tests pass | 3–8 | Security suite |
| 24 | Failed actions reported honestly | 4–8 | Fault-injection tests |
| 25 | Local demo without public launch | 9 | Demo script |

## 4. Assumptions

- Development continues in this cloud container and/or the owner's machine; owner's hardware is still unknown.
- Owner reviews at phase boundaries.

## 5. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Free Serbian STT/TTS below quality bar | Criteria 16–18 | Measure in Phase 6 early spike (can be pulled forward); paid fallback proposal |
| Local LLM too weak for Serbian reasoning on CPU | Criteria 2–4, 9, 11 | Model abstraction; dev with mock + local; owner decision D-04 on hosted model |
| Meta/TikTok require verified business & app review | Real connectors | Simulators in MVP; real integration after approval |
| Payment providers for Serbia unclear | Real payments | Simulated provider; research ticket |

## 6. Open questions

Q-03 (hardware), Q-05 (paid LLM), Q-08 (payments) in [`20_DECISIONS_AND_OPEN_QUESTIONS.md`](20_DECISIONS_AND_OPEN_QUESTIONS.md).
