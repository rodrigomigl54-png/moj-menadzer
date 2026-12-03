# 04 — System Architecture

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | **Proposed** — requires owner approval (decision D-01) |

## Purpose

Define the structure of the system, technology choices and the reasons for them.

## 1. Architectural style

**Modular monolith** in a TypeScript monorepo, plus one Python service for real-time voice/ML, plus a job worker. No microservices: one team, one product, local-first MVP. Module boundaries are enforced in code (package boundaries + lint rules), so modules can be extracted later if load requires.

## 2. Component diagram

```
                ┌──────────────────────────── Owner browser ───────────────────────────┐
                │  apps/web  (Next.js, React, Tailwind, Radix)  — owner application    │
                └───────────────┬───────────────────────────────┬──────────────────────┘
                                │ HTTPS (JSON, SSE)             │ WebRTC (audio)
                                ▼                               ▼
┌───────────────────────────────────────────────┐     ┌─────────────────────────────┐
│ apps/api  (Fastify + Zod)                     │     │ LiveKit server (self-host)  │
│  auth · tenancy · REST/SSE · webhooks ingress │     └──────────────┬──────────────┘
│  ┌──────────────── domain modules ──────────┐ │                    │
│  │ business · brain · customers · inbox     │ │     ┌──────────────▼──────────────┐
│  │ sites · commerce · automations · learning│ │◄───►│ services/voice (Python)     │
│  │ ai-orchestrator · agents · models        │ │ RPC │ livekit-agents worker       │
│  │ connectors · consent · reports           │ │     │ VAD → STT → (API) → TTS     │
│  └──────────────────┬───────────────────────┘ │     └─────────────────────────────┘
│        ┌────────────▼────────────┐            │
│        │ POLICY ENGINE (gate)    │◄── every consequential action
│        │ + AUDIT LOG             │            │
│        └────────────┬────────────┘            │
└─────────────────────┼─────────────────────────┘
                      │
      ┌───────────────▼───────────────┐      ┌───────────────────────────┐
      │ PostgreSQL 16 (+RLS, pgvector)│◄────►│ apps/worker (pg-boss jobs)│
      └───────────────────────────────┘      │ connectors, sends, builds │
      ┌───────────────────────────────┐      └─────────────┬─────────────┘
      │ Object storage (local FS /    │                    │
      │ S3-compatible later)          │      ┌─────────────▼─────────────┐
      └───────────────────────────────┘      │ Connector adapters        │
                                             │ real | simulator          │
      ┌───────────────────────────────┐      └───────────────────────────┘
      │ apps/site-host (static server │
      │ for generated sites + widget) │
      └───────────────────────────────┘
```

## 3. Monorepo layout (proposed)

```
apps/
  web/          owner application (Next.js)
  api/          HTTP API, webhooks, SSE (Fastify)
  worker/       background jobs (pg-boss)
  site-host/    local static host for published/preview sites
services/
  voice/        Python voice agent (livekit-agents, faster-whisper, TTS adapter)
packages/
  core/         shared types, ids, errors, Result, clock, i18n keys
  db/           Drizzle schema, migrations, RLS policies, tenant-scoped client
  policy/       policy engine (pure, deterministic)
  audit/        audit writer
  ai/           model abstraction, providers (mock, ollama, hosted…), prompt assets
  agents/       agent framework + specialist agents + tool registry
  brain/        Business Brain, retrieval
  sites/        site document schema, component library, renderer, generator
  commerce/     catalogue, inventory, orders, payments abstraction
  connectors/   connector SDK, manifests, adapters, simulators
  consent/      communication permission engine
  automations/  automation engine
  learning/     outcome & lesson memory
  ui/           design system components & tokens
tests/          cross-package E2E, security, chaos suites
docs/
```

## 4. Technology choices

| Concern | Choice | Licence (verified) | Why | Alternatives considered |
|---|---|---|---|---|
| Language | TypeScript (Node 22) | — | One language for UI, API, site renderer; strong typing | Python-only (weaker UI story) |
| Owner app | Next.js 16 + React 19 | MIT | Mature, SSR, i18n routing, good DX | Vite SPA (simpler, but site renderer benefits from React SSR anyway) |
| Styling / components | Tailwind 4 + Radix primitives (shadcn-style, owned code) | MIT | Accessible primitives, themeable tokens, no vendor lock | MUI (heavier, opinionated look) |
| API | Fastify 5 + Zod 4 | MIT | Fast, schema-first, plugin isolation | NestJS (heavier), Next route handlers (mixes concerns, weaker for webhooks/workers) |
| DB | PostgreSQL 16 + pgvector | PostgreSQL licence | RLS for tenant isolation, JSONB for site docs, vectors in same DB | Separate vector DB (more ops) |
| ORM / migrations | Drizzle | Apache-2.0 | SQL-close, works with RLS session variables | Prisma (RLS harder) |
| Jobs | pg-boss | MIT | Queue in Postgres; no Redis needed | BullMQ + Redis |
| Auth | Better Auth (self-hosted) | MIT | Sessions in our DB, TOTP/passkey plugins, no external service | Supabase Auth (ties to Supabase), Auth.js |
| Realtime UI | Server-Sent Events | — | Simple, proxy-friendly | WebSockets |
| Voice transport | LiveKit server + client SDKs | Apache-2.0 | Production-grade WebRTC SFU, self-hostable, agent framework | Pipecat (BSD-2) — kept as fallback |
| Voice worker | livekit-agents (Python) | Apache-2.0 | Turn detection, interruption handling, plugin model | Custom pipeline |
| STT | faster-whisper (+ Serbian fine-tune candidate) | MIT (code) | Local, free; quality to be measured | Paid cloud STT (approval) |
| VAD | Silero VAD | MIT | Standard, CPU-cheap | WebRTC VAD |
| TTS | **Undecided** — see [`13_VOICE_WEBRTC.md`](13_VOICE_WEBRTC.md) | — | No verified free Serbian voice yet | — |
| LLM | Provider abstraction: `mock`, `ollama` (local), hosted providers behind approval | SDKs Apache-2.0/MIT | Owner-controlled, swappable | — |
| Testing | Vitest, Playwright, axe-core, Lighthouse | MIT / Apache-2.0 / MPL-2.0 | — | Jest |
| Logging | pino (JSON) + OpenTelemetry later | MIT | Structured, redaction support | — |

## 5. Key cross-cutting mechanisms

1. **Tenant context**: every request resolves `owner_id` + `business_id`; DB connection sets `app.business_id` via `SET LOCAL`; RLS policies on every tenant table; application repositories also require a `TenantContext` parameter (defence in depth).
2. **Action Gateway**: the only path to side effects. `ActionRequest → policy.evaluate → (approval) → execute → verify → audit`. Agents get tools that create Action Requests; they never hold connector credentials.
3. **Outbox pattern**: domain changes and external calls are recorded transactionally, then executed by the worker with retries, idempotency keys and circuit breakers.
4. **Untrusted content boundary**: anything from customers, documents, websites, emails is wrapped as data with provenance; never concatenated into system instructions; tool outputs re-validated.
5. **Configuration**: typed config from environment; secrets never in repo; `.env.example` documents keys.

## 6. Deployment (MVP)

Local only: `docker compose` for Postgres, LiveKit, mail catcher; `pnpm dev` for apps; Python voice service in its own venv/container. No public endpoints. See [`19_DEPLOYMENT_AND_OPERATIONS.md`](19_DEPLOYMENT_AND_OPERATIONS.md).

## Assumptions

- Single-region, single-instance deployment for MVP.
- Owner machine or dev container has Docker.

## Risks

| Risk | Mitigation |
|---|---|
| Two languages (TS + Python) | Python limited to voice/ML service with a narrow RPC contract |
| Next.js upgrade churn | Owner app uses stable features only; renderer independent of Next |
| RLS misconfiguration | Automated tests per table that attempt cross-tenant reads/writes; migration lint that rejects tenant tables without RLS |

## Acceptance criteria

- Owner approves D-01 (architecture & stack).
- Phase 3 skeleton builds, lints, tests in CI with the layout above.

## Open questions

- D-01 approval; Q-03 owner hardware.
