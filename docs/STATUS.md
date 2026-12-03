# Project Status

| Field | Value |
|---|---|
| Last updated | 2026-12-03 |
| Current phase | **Faza 1 — static browser demo (7 core modules) built and tested** → awaiting owner decision on GitHub Pages publication (see [`DEMO_GITHUB_PAGES.md`](DEMO_GITHUB_PAGES.md)) |
| Deployment | **No production deployment.** Planned public preview: static demo on GitHub Pages (`https://rodrigomigl54-png.github.io/moj-menadzer/`) — **not published yet**: the repository is private and Pages on a free plan requires a public repository (owner decision). Codespaces is no longer the preview path (owner direction; [`PREVIEW.md`](PREVIEW.md) kept for reference only). No real accounts, no paid service. |
| Audit | [`audit/POST_MVP_AUDIT.md`](audit/POST_MVP_AUDIT.md) and the other documents in [`audit/`](audit/) |

## Phase progress

| Phase | Status | Notes |
|---|---|---|
| 0 — Inspection | ✅ Done | [`PHASE_0_INSPECTION_REPORT.md`](PHASE_0_INSPECTION_REPORT.md) |
| 1 — Documentation | ✅ Done | Docs 00–20 + voice sample evaluation |
| 2 — Architecture decisions | ✅ Resolved under the autonomous directive | Safe defaults chosen and recorded in [`20`](20_DECISIONS_AND_OPEN_QUESTIONS.md) §2a (ADR-011…ADR-022). Owner may revise. |
| 3–8 — Implementation | ✅ Local MVP | Backend, owner UI, generated sites, e-commerce simulator, voice service, simulated connectors |
| 9 — Production | ⛔ Not started (by rule) | No deploy, domain, hosting or real integrations without owner approval |

## What exists (summary)

| Area | State |
|---|---|
| Backend API (`apps/server`) | Fastify 5 + TypeScript, PostgreSQL 16 with RLS on 46/50 tables, 3 migrations |
| Owner app (`apps/web`) | React 19, 15 sections, light/dark, responsive (390 px+) |
| Generated sites | Local host on :4100 (`/s/<slug>/`), secret draft previews (`/p/<token>/`), strict CSP |
| Voice (`services/voice`) | Python aiortc WebRTC, Silero VAD (ONNX), espeak-ng TTS, STT adapter **not active** |
| Agents | Central manager + 10 specialist agents, all through one action gateway |
| Connectors | 8 simulated channels (WhatsApp, Instagram, Facebook, TikTok, email, web chat, web voice, web forms) |
| Payments | Local simulator only; no card fields exist anywhere |

## Test results (2026-12-03, last full run in the development environment; GitHub Actions CI is now **manual only** (`workflow_dispatch`) to keep the private repository at 0 $ — see `.github/workflows/ci.yml`)

| Suite | Command | Result |
|---|---|---|
| Server unit + integration (vitest, isolated `_test` DB) | `pnpm test` | **110 passed / 0 failed** (8 files) |
| Voice unit (Python unittest) | part of `pnpm test:voice` | **16 passed / 0 failed** |
| Voice end-to-end (real WebRTC client → API → voice service) | `pnpm test:voice` | **17 passed / 0 failed** |
| Browser E2E (Playwright + Chromium, fake microphone) | `pnpm test:e2e` | **18 passed / 0 failed / 0 skipped** |
| Static demo — unit (vitest) | `pnpm test:demo` | **19 passed / 0 failed** |
| Static demo — browser E2E over the Pages build (15 required checks + safety) | `pnpm test:demo:e2e` | **18 passed / 0 failed** |
| Static demo — build | `pnpm build:demo` | pass |
| Type checks (server + web) | `pnpm typecheck` | pass |
| Secret scan | `pnpm check:secrets` | OK |

## Known blockers / limitations

1. **No Serbian speech recognition (STT).** No free, offline, verified Serbian model obtainable without Hugging Face (forbidden). Adapter exists (`MM_VOICE_STT_CMD`); in the meantime the voice UI offers typed input and says clearly that speech is not understood.
2. **TTS is espeak-ng (`sr`)** — free and local, but robotic. No better free Serbian voice verified. The voice sample `naracija_test.mp3` is **not** used and was not cloned.
3. **No LLM.** The AI manager and agents run in a clearly labelled deterministic mode (rules + templates over confirmed Business Brain facts). Ollama endpoint is configurable (localhost only) but no model is installed.
4. All external channels and payments are **simulators**.
5. `owners` and `sessions` tables are global (no RLS) by design — authentication must look up an account before a tenant context exists. Access is only through the auth module.
6. Rate limiting is in-memory (single process); adequate for local use only.

## Money spent

None. No paid service, API, model, domain, hosting, certificate or trial was activated.
