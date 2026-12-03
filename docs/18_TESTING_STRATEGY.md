# 18 — Testing Strategy

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Proposed |

## Purpose

How correctness, security, AI behaviour, voice quality and reliability are verified (Master Prompt §21). A module is not complete until its tests exist and pass.

## 1. Test layers

| Layer | Tooling | Scope |
|---|---|---|
| Unit | Vitest, pytest | Pure logic: policy, consent, shipping, state machines, transliteration, normalisation |
| Property-based | fast-check (licence to verify) | Policy invariants, money arithmetic, patch ops |
| Integration | Vitest + real Postgres (Docker) | Repositories, RLS, outbox, jobs |
| Connector conformance | Shared suite vs simulators | Auth, refresh, webhooks, rate limits, revoke |
| E2E | Playwright | User flows UF-01…UF-11, light/dark, 3 breakpoints |
| AI evaluation | Custom harness, mock + real models | Grounding, tool use, policy compliance, Serbian quality |
| Website quality | Playwright + axe-core + Lighthouse | Generated-site gates |
| Voice | Audio-loop tests (synthetic audio files → transcripts → responses), WER/MOS evaluation | STT/TTS/pipeline |
| Security | Dedicated suites + dependency/secret scanning | See §2 |
| Reliability / chaos | Fault injection in simulators and DB | See §2 |

## 2. Required adversarial suites (from Master Prompt §21)

- **Security**: cross-tenant access on every endpoint and table; unauthorised actions; permission escalation attempts (agent tries to change rules); prompt-injection corpus (Serbian/English, direct and indirect via documents, emails, web pages, customer messages); malicious uploads; secret exposure scan of logs and responses; auth failures (brute force, session fixation, CSRF); webhook forgery/replay; customer-data isolation in retrieval and logs.
- **AI**: incorrect business info in sources; contradictory instructions (owner vs rule vs document); missing info; ambiguous requests; wrong model selection; unsafe agent actions; memory contamination (lesson from tenant A visible to B); incorrect learning conclusions (single spike).
- **Website Builder**: 3 categories × multiple business types; design-direction diversity; responsive; Serbian (Latin/Cyrillic) and multilingual; conversational edits (targeted only); rollback; publish permissions; invalid product info; broken pages; a11y; SEO; performance.
- **E-commerce**: product creation; inventory races; order creation; shipping; digital delivery; payment failure; duplicate and invalid payment notifications; unauthorised refunds.
- **Voice**: Serbian recognition and pronunciation; interruptions; noise; silence; unclear speech; slow network; disconnects; STT/TTS failure; handoff; licence check of every voice model in CI manifest.
- **Communication**: incoming/outgoing; consent; opt-out; platform rules; failed delivery; duplicates; unauthorised bulk; wrong recipient; rate limits.
- **Reliability**: API downtime; DB interruption; network interruption; queue failure; expired tokens; exhausted retries; partial execution; recovery; emergency stop during execution.

## 3. Test data

Synthetic only: seed generator producing businesses (salon, restaurant, auto-servis, butik, e-book prodavnica…), customers, conversations, orders — all clearly fake.

## 4. CI gates (from Phase 3)

Lint + typecheck + unit + integration + security suites on every push; E2E and website-quality suites on PRs; licence and secret scanning; coverage thresholds on critical modules (policy, tenancy, consent, payments ≥ 80 % lines, 100 % of policy hard rules covered).

## Acceptance criteria

All suites listed exist before the corresponding phase is marked complete; failures are reported, never skipped to get green.
