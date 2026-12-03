# 19 — Deployment & Operations

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Proposed — MVP is local only |

## Purpose

How the system runs locally now, how it is operated reliably, and what must be decided before any public deployment (Master Prompt §17, §18).

## 1. Local MVP environment

| Component | How it runs |
|---|---|
| PostgreSQL 16 + pgvector | Docker Compose |
| LiveKit server | Docker Compose (dev keys generated locally, never committed) |
| Mail catcher (SMTP/IMAP test) | Docker Compose (tool TBD, licence to verify) |
| apps/web, apps/api, apps/worker, apps/site-host | `pnpm dev` |
| services/voice | Python venv or container |
| Local models (optional) | Ollama, if hardware allows |

Configuration via `.env` (git-ignored) with a committed `.env.example`. One command bootstrap (`pnpm setup`) planned for Phase 3.

## 2. Reliability mechanisms

Health endpoints (`/healthz`, `/readyz`) per app; structured JSON logs with request/tenant correlation IDs (personal data redacted); job queue with retries + dead-letter; idempotency keys; circuit breakers per integration; timeouts on every outbound call; integration health dashboard; incident records shown in Task & Approval Center; graceful degradation (voice → text, AI → safe message + human follow-up).

## 3. Future production (requires approval — not part of MVP)

| Decision | Options | Notes |
|---|---|---|
| Hosting | EU/Serbia VPS (e.g. Hostinger VPS), managed Postgres, Supabase | All paid beyond free tiers; Supabase Free not assumed suitable for real customer data (backups, retention, compliance) |
| Object storage | S3-compatible | Paid |
| TURN server for WebRTC | coturn (self-host) | Needed for restrictive networks |
| Monitoring | OpenTelemetry + self-hosted Grafana stack, or paid service | — |
| Backups | Encrypted daily + PITR; restore drills | — |

## Acceptance criteria

- Fresh clone → documented setup → all apps running locally with seed data in ≤ 15 min on dev hardware.

## Open questions

- D-11 production hosting (later); Q-03 owner hardware.
