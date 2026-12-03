# Phase 0 — Repository & Environment Inspection Report

| Field | Value |
|---|---|
| Version | 1.0 |
| Date | 2026-12-03 |
| Status | Complete — awaiting owner review |
| Author | Lead engineering (AI-assisted) |

## 1. Purpose

Record exactly what existed before any work started, what the development environment can and cannot do, and which external facts were verified versus assumed. Every later decision references this report.

## 2. Repository state (before Phase 1)

| Item | Finding |
|---|---|
| Remote | `rodrigomigl54-png/moj-menadzer` (GitHub) |
| Branches | `main`, `claude/nice-cray-fodtt3` (working branch) — both at the same single commit |
| Commits | 1 — `f77902e Initial commit` (2026-12-03) |
| Files | `README.md` containing only the heading `# moj-menadzer` |
| Code, tests, config, docs, CI | **None** |
| Secrets in history | None (single commit, one 14-byte file) |

**Conclusion:** there is no existing code to reuse or protect. Nothing was deleted or overwritten. The README is extended, not replaced (the original heading is kept).

## 3. Development environment

The inspection ran in a **cloud development container**, not on the owner's own computer. Results describe this container; the owner's machine must be inspected separately before deciding what runs locally there.

| Resource | Finding | Implication |
|---|---|---|
| OS | Ubuntu 24.04.5 LTS, x86_64 | Standard Linux target |
| CPU | 4 vCPU | Adequate for dev; slow for local LLM / large STT models |
| RAM | 15 GiB | Small local models only (≈ 7–8B quantized at most, slowly) |
| GPU | **None** | Local real-time Whisper-large / LLM inference is not realistic here |
| Disk | Ample for dev | — |
| Node.js | 22.x, npm 10, pnpm 10 | TypeScript monorepo feasible |
| Python | 3.13 | Voice/ML services feasible |
| PostgreSQL client | psql 16 | Postgres-based design feasible |
| Docker | 29.x | Local Postgres / LiveKit via containers feasible |
| ffmpeg / ffprobe | 6.1 | Audio analysis and transcoding available |
| Rust, Java, Go | present | Not needed |
| Chromium + Playwright | pre-installed | E2E/UI testing, screenshot QA, Lighthouse/axe runs |

### Network restrictions observed (this container)

| Host | Result |
|---|---|
| `registry.npmjs.org`, `pypi.org` | Reachable |
| `github.com` | Reachable |
| `huggingface.co` | **Blocked by the environment's network policy** |
| `openaipublic.azureedge.net`, `alphacephei.com`, `download.pytorch.org` | Blocked / unreachable |
| `developers.facebook.com`, `shopify.dev`, `developers.tiktok.com` (direct) | Blocked from the shell; official docs were consulted through web search instead |

**Consequence:** speech models (Whisper, Piper voices, Silero weights) could not be downloaded, so **no STT transcription or TTS synthesis test was possible in this session**. This is reported as an open item, not worked around.

## 4. External research — verification status

Legend: **Verified** = confirmed from an official source or package registry in this session. **Secondary** = from third-party sources only. **Not verified** = not checked yet; must not be relied upon.

### 4.1 Package licenses (verified from npm / PyPI registry metadata, 2026-12-03)

| Package | License | Note |
|---|---|---|
| next 16.x, react 19.x, tailwindcss 4.x, @radix-ui/* | MIT | |
| fastify 5.x | MIT | |
| drizzle-orm | Apache-2.0 | |
| zod 4.x | MIT | |
| pg-boss | MIT | Postgres-backed job queue |
| better-auth | MIT | Candidate auth library |
| livekit-client, livekit-server-sdk, @livekit/components-react | Apache-2.0 | |
| livekit-agents (PyPI) | Apache-2.0 | |
| pipecat-ai (PyPI) | BSD-2-Clause | Alternative voice framework |
| faster-whisper, ctranslate2, openai-whisper | MIT | Code license; model weights checked separately |
| silero-vad | MIT | |
| piper-tts 1.8 (PyPI) | **GPL-3.0-or-later** | Copyleft — must run as a separate process/service |
| kokoro | Apache-2.0 | No Serbian support known (not verified) |
| vitest | MIT | |
| @playwright/test, lighthouse | Apache-2.0 | |
| axe-core | MPL-2.0 | File-level copyleft; fine to use unmodified |
| @shopify/shopify-api | MIT | |
| stripe (SDK) | MIT | SDK license only — service availability in Serbia NOT verified |
| nodemailer | MIT-0 | |
| imapflow | MIT | |
| libsodium-wrappers | ISC | |
| sharp | Apache-2.0 | Bundles libvips (LGPL-3.0) binaries — acceptable as dynamic library, to be noted |
| pino, i18next, ollama (JS) | MIT | |
| @anthropic-ai/sdk, openai (SDKs) | Apache-2.0 | SDKs are free; the APIs are **paid** |

### 4.2 External services (status as of 2026-12-03)

| Service | Status | Evidence level |
|---|---|---|
| LiveKit server (self-hosted) | Confirmed free (Apache-2.0, self-host) | Verified (README) |
| LiveKit Cloud | Paid / free tier with limits | Secondary — pricing not checked |
| WhatsApp Business Platform (Cloud API) | **Paid** per business-initiated message, by category and market; user→business messages not charged; rates change quarterly | Verified (Meta pricing page summary); exact Serbia rates not retrieved |
| Instagram API with Instagram Login (messaging) | Free API; requires professional account; Advanced Access + App Review for apps serving other businesses (tech provider) | Verified (Meta docs summary) |
| Facebook Pages / Messenger API | Not yet verified | — |
| TikTok Content Posting API | Free API; app review / audit required before public visibility; explicit user consent per upload | Verified (TikTok developer docs summary) |
| TikTok Business Messaging API | Region-dependent availability; Serbia **not verified** | Secondary |
| Shopify Admin API | Free API; **GraphQL required for new public apps since 2025-04-01**; REST is legacy | Verified (Shopify changelog) |
| Hostinger API | Official REST API for domains, DNS, VPS, with SDKs | Verified (developers.hostinger.com) |
| GoDaddy Domains/DNS API | Official announcement (Apr 2026): threshold reduced to 1 domain; older policy required 10+ domains — conflicting sources | Verified (announcement) but needs account test |
| Namecheap API | Requires ≥20 domains, or ≥$50 balance, or ≥$50 spent in 2 years; IPv4 whitelist | Secondary (official FAQ quoted) |
| "Mint" hosting provider | Not identified / not verified | — |
| Stripe for Serbian merchants | **Not confirmed — likely unsupported** for Serbia-registered businesses | Secondary, conflicting |
| Serbian bank e-commerce acquiring (Banca Intesa, Raiffeisen RaiAccept, ProCredit) | Exist; require a registered Serbian business; fees unknown | Secondary |
| DinaCard | National card scheme, usable online with domestic acquirers | Secondary (NBS site) |
| Supabase Free | Not verified in this session | — |
| Paid LLM APIs (Anthropic, OpenAI, Google …) | **Paid** | Verified (provider pricing tables exist; no account activated) |
| Cloud TTS/STT with Serbian (Azure, Google, ElevenLabs …) | **Paid** (free trials may exist) | Not verified for Serbian quality or current prices |

### 4.3 Speech technology for Serbian

| Component | Finding | Evidence |
|---|---|---|
| Whisper large-v3 zero-shot, Serbian | Weak. FLEURS CER ≈ 16 % reported by a fine-tune author; a competitor benchmark claims very high WER. | Secondary |
| Community Serbian Whisper fine-tunes (e.g. `Sagicc/whisper-large-v3-sr-combined`) | Model card reports WER ≈ 5.6 % on its eval set, license Apache-2.0 claimed | Secondary — training-data licenses, Latin/Cyrillic output and real-world robustness unverified |
| Piper Serbian voice (`sr_RS-serbski_institut-medium`) | Exists in the Piper voices repo. Model card (license, dataset, and whether it is actually **Serbian or Sorbian** — "Serbski institut" is the name of the Sorbian Institute in Germany) **could not be read** (Hugging Face blocked) | Not verified — high risk |
| Piper engine | Current maintained engine `OHF-Voice/piper1-gpl` is GPL-3.0 | Verified (GitHub, PyPI) |
| Meta MMS-TTS | Generally CC-BY-NC-4.0 (non-commercial) | Not verified — background knowledge; treat as unusable until checked |
| Coqui XTTS-v2 | Coqui Public Model License — non-commercial | Secondary |
| Kokoro-82M | Apache-2.0; Serbian not among its languages (not verified) | Secondary |

## 5. Voice sample

See [`research/VOICE_SAMPLE_EVALUATION.md`](research/VOICE_SAMPLE_EVALUATION.md). Summary: the file is technically intact and clean, but it is almost certainly **synthetic (TTS-generated)**, is **English-only**, its **commercial-use rights are unknown**, and it **cannot by itself produce natural Serbian speech**. Status: **not approved for use**.

## 6. What exists / can be reused / must be built

| Category | Result |
|---|---|
| Existing project code | None |
| Reusable (open-source, license-verified) | UI stack (Next.js, React, Tailwind, Radix), API (Fastify, Zod), data (Postgres, Drizzle, pg-boss), voice transport (LiveKit), STT (faster-whisper), VAD (Silero), testing (Vitest, Playwright, axe-core, Lighthouse), connector SDKs (Shopify, nodemailer, imapflow) |
| Must be built | Everything product-specific: tenant model, permission/policy engine, audit, Business Brain, AI orchestration, agent framework, Website Builder (site document model, generator, editor, renderer), e-commerce core, connector framework and simulators, voice agent orchestration, automation engine, learning memory, UI |

## 7. Limitations of this inspection

1. Owner's own computer not inspected (hardware for local models unknown).
2. No speech model could be downloaded → no STT/TTS quality measurement.
3. Several official developer portals were only reachable via search summaries; exact current prices were not retrieved.
4. No account on any external service was created or used (by design — rule 2 and 7).
