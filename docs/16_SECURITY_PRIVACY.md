# 16 — Security, Privacy & Data Protection

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Proposed — foundational |

## Purpose

Security-first design requirements and the threat model (Master Prompt §16).

## 1. Assets

Owner credentials; integration tokens; customer personal data; business data; payment state; published websites; audit log integrity; AI model budgets.

## 2. Threat model (summary)

| Threat | Vector | Controls |
|---|---|---|
| Cross-tenant data access | Bug in query, missing filter, shared cache, vector search | RLS on every tenant table; app-level tenant context; tenant-keyed caches; vector queries filtered by business; automated cross-tenant tests per endpoint |
| Account takeover | Credential stuffing, phishing | Argon2id hashing (via auth lib), rate limiting, TOTP, session rotation, re-auth for sensitive operations, breached-password check (offline list — to verify licence) |
| Privilege escalation by AI | Prompt injection, tool misuse | Deterministic policy gate; agents cannot alter policy; untrusted-content tagging; approval for untrusted-derived actions |
| Malicious uploads | Zip bombs, polyglots, scripts in PDF/SVG | Allow-list types, magic bytes, size limits, sandboxed parsing, SVG sanitisation or rasterisation, never served inline from app origin |
| XSS in generated sites | Content injection | Structured site documents, sanitised rich text, strict CSP, separate origin for sites |
| Webhook forgery/replay | Fake payment/shop events | Signature verification on raw body, timestamp window, event-id uniqueness |
| Secret leakage | Logs, repo, model context | Secrets only in env/encrypted store; pino redaction; secret scanning in CI (gitleaks — licence to verify); never in prompts |
| SSRF via Research agent | Fetching internal URLs | Egress allow-list, block private IP ranges, DNS rebinding protection |
| Abuse of website widgets | Spam, cost exhaustion | Rate limits per IP/session, bot checks, per-business AI budget caps |
| Audit tampering | DB modification | Append-only grants, hash chain, periodic anchoring |

## 3. Controls checklist

- **Authentication**: owner-only; email verification; password + TOTP; session cookies `HttpOnly`, `Secure`, `SameSite=Lax`; CSRF protection on state-changing requests.
- **Authorisation**: tenant guard middleware + RLS + policy engine for actions.
- **Encryption in transit**: TLS everywhere outside localhost; WebRTC is encrypted by protocol (DTLS-SRTP).
- **Encryption at rest**: disk/volume encryption at hosting level (deployment decision) + application-level envelope encryption for integration secrets (AES-256-GCM / libsodium; master key outside DB).
- **Input validation**: Zod on every API boundary; size limits; output encoding.
- **Rate limiting**: per IP, per owner, per business, per public widget.
- **Data minimisation**: collect only listed fields; voice audio not retained; analytics aggregated.
- **Retention & deletion**: scheduled jobs enforce retention ([`05_DATABASE_DESIGN.md`](05_DATABASE_DESIGN.md)); export (JSON/CSV) and deletion workflows per customer and per business.
- **Integration revocation**: one click → token revoked at provider (where API exists) + local secret destroyed.
- **Emergency stop**: global and scoped ([`08_PERMISSION_SYSTEM.md`](08_PERMISSION_SYSTEM.md)).
- **Dependency hygiene**: lockfiles, `pnpm audit`/OSV scanning, licence checks in CI (deny GPL/AGPL in linked JS code; Python GPL components only as separate processes).
- **Backups**: daily encrypted Postgres dumps + restore test (outside MVP-local scope, planned for deployment).

## 4. Privacy

- Applicable law: Serbian Law on Personal Data Protection (ZZPL, modelled on GDPR); GDPR may apply for EU customers. Roles: the business owner is the controller for their customers' data; Moj Menadžer operator is a processor → data processing agreement needed before commercial launch (Q-09).
- No training of general models on customer data; model providers' retention policies shown before enabling a hosted model.
- Website visitors informed when talking to AI.

## 5. Synthetic data rule

Until owner authorises controlled real-data testing, all data is synthetic (seed generators with clearly fake Serbian names, `.test` domains, `+381 60 000 xxxx` style fake numbers).

## Acceptance criteria

Security suite (doc 18) green; no secrets detected in repo history; threat model reviewed each phase.

## Open questions

- Q-09 legal counsel; Q-22 hosting jurisdiction (EU/Serbia) for production.
