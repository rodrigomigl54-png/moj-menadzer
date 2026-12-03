# 20 — Decisions & Open Questions

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Living document |

## Purpose

Single register of architecture decisions (ADR-style), decisions awaiting the owner, and open questions. Nothing expensive or irreversible is decided silently.

## 1. Decisions requiring owner approval

| ID | Decision | Recommendation | Cost impact | Status |
|---|---|---|---|---|
| D-01 | Architecture & stack: modular monolith, TypeScript monorepo (Next.js, Fastify, Postgres+RLS, Drizzle, pg-boss, Better Auth) + Python voice service (LiveKit) — [`04`](04_SYSTEM_ARCHITECTURE.md) | Approve | Free (all OSS, licences verified) | **Pending** |
| D-02 | Database hosting for development: local PostgreSQL in Docker (recommended) vs Supabase Free | Local Postgres; keep schema portable to Supabase/managed Postgres | Free | **Pending** |
| D-03 | Documentation language: English (technical docs) with Serbian product copy; Serbian translation of docs on request | English docs | — | **Pending** |
| D-04 | Use of a hosted (paid) LLM for Serbian reasoning quality, with monthly cap; until then mock + local models | Decide after Phase 4 evaluation report shows the quality gap with numbers | **Paid** | Pending (not needed before Phase 4) |
| D-05 | Serbian TTS engine/voice | Decide after evaluation (doc 13 §5) | Free or paid | Pending (blocked on model access) |
| D-06 | Website Builder architecture: Site Document + design-token system + component variants + static renderer — [`11`](11_WEBSITE_BUILDER.md) | Approve | Free | **Pending** |
| D-07 | Allow `huggingface.co` (model downloads) in the cloud development environment, or run voice/model evaluation on the owner's machine | Allow host (needed for STT/TTS evaluation and Piper model cards) | Free | **Pending** |
| D-08 | Real payment provider for Serbia | Keep simulator; research Serbian acquirers in Phase 5; decide before any real sale | Paid (fees) | Pending |
| D-09 | Create Shopify Partner account + development store for connector testing | Approve when Phase 5 starts | Believed free (verify) | Pending |
| D-10 | Navigation grouping (15 sections in 5 groups) — [`17`](17_UI_UX_DESIGN_SYSTEM.md) | Approve | — | **Pending** |
| D-11 | Production hosting/jurisdiction | Later (post-MVP) | Paid | Deferred |
| D-12 | Order of unlocking real integrations after MVP | Email → Shopify dev store → Hostinger DNS → Meta (WhatsApp/Instagram/Facebook) → TikTok | Some paid | Deferred |

## 2. Architecture decision records (engineering, within authority)

| ADR | Decision | Reason |
|---|---|---|
| ADR-001 | Default-deny deterministic policy engine; no LLM in authorisation | Safety; testability |
| ADR-002 | All side effects via ActionRequest + Action Gateway; agents never hold credentials | Containment against prompt injection |
| ADR-003 | Tenant isolation: RLS + app-level tenant context (defence in depth) | Cross-tenant risk is the highest-impact failure |
| ADR-004 | Money as integer minor units + ISO currency | Correctness |
| ADR-005 | Immutable site versions; rollback creates new version | Auditability |
| ADR-006 | Hosted checkout / tokenised payments only | No card data in scope |
| ADR-007 | Every connector has a simulator implementing the same interface | Local MVP, deterministic tests |
| ADR-008 | GPL components (e.g. Piper) only as separate processes, never linked into the TS codebase | Licence hygiene |
| ADR-009 | Media files never committed to Git | Repository rule |
| ADR-010 | Voice audio not stored by default | Data minimisation |

## 3. Open questions for the owner

| ID | Question |
|---|---|
| Q-01 | Is there a registered company (Serbia or elsewhere) behind Moj Menadžer? Affects payment providers, Meta/TikTok business verification, contracts. |
| Q-02 | Origin and rights of `naracija_test.mp3` (which tool/service or which person)? Do you need that specific voice, or any natural Serbian voice? |
| Q-03 | Your own computer's hardware (CPU, RAM, GPU model/VRAM, OS)? Determines local LLM/STT/TTS feasibility. |
| Q-04 | Which 2–3 business types should be the first pilot focus (e.g. frizerski salon, restoran, butik)? |
| Q-05 | If a paid LLM is later approved, what monthly budget ceiling for development testing? |
| Q-06 | Preferred default voice (female/male), and should owners choose among several voices? |
| Q-07 | Preferred review cadence (end of each phase, weekly)? |
| Q-08 | Do you already have a bank/acquirer relationship for card payments in Serbia? |
| Q-09 | Can you engage a lawyer/accountant later for ZZPL compliance, retention periods, terms/privacy templates, e-fiscalisation? |
| Q-11 | Should appointment booking be a native Moj Menadžer feature (MVP) or a connector to external calendars later? |
| Q-12 | Is live human takeover of a voice conversation needed in MVP, or is "create follow-up task" enough? |
| Q-13 | Accept proposed safe default limits per business mode (to be proposed in Phase 2)? |
| Q-14 | Allow automated public-information research about a business beyond its own website/social pages during onboarding? |
| Q-15 | Allow auto-validation of low-impact lessons, or always owner validation? |
| Q-16 | Image sources for generated sites: owner uploads only, curated free-licence libraries, AI generation (may be paid)? |
| Q-17 | What is "Mint" in the hosting list (exact provider name/URL)? |
| Q-18 | Default Serbian script for generated sites and the app: Latin, Cyrillic, or owner's choice at onboarding? |
| Q-19 | VAT / fiscalisation requirements for target merchants (to be confirmed with an accountant). |
| Q-20 | Which real integration matters most for you first (see D-12)? |
| Q-21 | Default outbound frequency limits per customer (proposal: max 2 non-transactional messages/week)? |
| Q-22 | Production data location preference (Serbia / EU)? |
| Q-23 | Brand identity for Moj Menadžer itself (logo, colours) — existing or to be designed? |

## 4. Known contradictions / tensions in the Master Prompt (resolved as proposed)

| Topic | Tension | Proposed resolution |
|---|---|---|
| "Free/open-source preferred" vs. "natural Serbian voice & strong Serbian AI" | Free options may not reach quality | Measure first; present costed paid options for approval |
| WhatsApp/Instagram/Facebook/TikTok "in MVP" vs. "do not connect real accounts" + business verification requirements | Real integration impossible in local MVP without approvals | Simulators with real-API-shaped contracts in MVP; real integration post-approval |
| Card payments "must be supported" vs. no paid services / Stripe likely unavailable in Serbia | Real card payments need a contract with an acquirer | Payment abstraction + simulator; COD; decision D-08 |
| "AI Website Builder publishes" vs. "no public publishing" | — | MVP publishes to local host only |
