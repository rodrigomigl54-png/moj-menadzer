# 01 — Product Requirements

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Draft — awaiting owner review |

## Purpose

Turn the Master Prompt into numbered, testable requirements. IDs are stable and referenced by tests and other documents. Priority: **M** = MVP must, **S** = MVP should, **L** = later.

## 1. Platform & access

| ID | Requirement | Pri |
|---|---|---|
| PLT-01 | Owner-only account with secure authentication (password + optional TOTP; passkeys later) | M |
| PLT-02 | One owner can manage multiple **business profiles**; each profile is a separate tenant for data isolation | M |
| PLT-03 | Business **modes**: standard templates (service, physical retail, digital products, hospitality, professional services) and Custom; a business may combine modes | M |
| PLT-04 | Regional settings per business: language, currency, date/number format, time zone, address format, tax label | M |
| PLT-05 | Serbian UI by default; English UI available; all strings localised via message catalogues | M |
| PLT-06 | Light and dark themes, user-selectable, persisted | M |
| PLT-07 | Responsive layout: mobile, tablet, desktop | M |

## 2. Central AI Manager & agents

| ID | Requirement | Pri |
|---|---|---|
| AI-01 | Owner converses with the AI Manager in text (Serbian/English) | M |
| AI-02 | Owner converses by voice in the app (WebRTC) | M |
| AI-03 | Manager understands business context from Business Brain (confirmed facts only as truth) | M |
| AI-04 | Manager routes work to specialist agents and explains which agent and why | M |
| AI-05 | Every proposed action is an explicit, structured **Action Request** evaluated by the policy engine before execution | M |
| AI-06 | Manager asks for clarification when information is missing or ambiguous | M |
| AI-07 | After execution, Manager verifies the result (read-back) and reports honestly, including partial failure | M |
| AI-08 | Owner can talk directly to an enabled specialist agent | S |
| AI-09 | Owner can enable/disable/restrict each agent; AI explains risks of enabling | M |
| AI-10 | Agents: Website Builder, E-commerce, Customer Communication, Customer Management, Business Analysis, Voice, Automation, Research (M); Social Media, Marketing & Advertising (S — Observe/Recommend only) | M/S |

## 3. Permissions & autonomy

| ID | Requirement | Pri |
|---|---|---|
| PRM-01 | Three autonomy levels: Observe, Recommend, Autonomous-within-limits; set per agent and per action type | M |
| PRM-02 | Per action type: allowed / requires approval / prohibited | M |
| PRM-03 | Limits: spending (default 0), message counts per period, automation runs, time windows, conditions | M |
| PRM-04 | Financial, legal, sensitive, destructive and public-facing actions always require explicit approval unless the owner sets a narrower explicit rule; some (refunds, payment configuration, deletion of business data) are **never** autonomous in MVP | M |
| PRM-05 | Global emergency stop; per-agent, per-integration and per-automation kill switches | M |
| PRM-06 | Agents cannot grant or modify permissions | M |
| PRM-07 | Every consequential action and every decision is written to an append-only audit log | M |

## 4. Business Brain

| ID | Requirement | Pri |
|---|---|---|
| BB-01 | Structured business facts (identity, services, products, prices, hours, locations, policies, FAQ, brand) | M |
| BB-02 | Each fact has provenance (owner, document, website, public research, AI inference) and status (unverified, confirmed, rejected, outdated) | M |
| BB-03 | Onboarding conversation in Serbian builds a draft Brain; owner confirms facts | M |
| BB-04 | Document upload (PDF, DOCX, TXT, images) with safe parsing and extraction into candidate facts | M |
| BB-05 | Website/social analysis of the owner's own public pages (with authorisation) into candidate facts | S |
| BB-06 | Owner can inspect, edit, delete any fact; deletion propagates to search indexes | M |
| BB-07 | Owner-defined business rules stored separately from facts | M |

## 5. Customers & Inbox

| ID | Requirement | Pri |
|---|---|---|
| CUS-01 | Customer records with minimal fields, channel identities, status, tags, notes | M |
| CUS-02 | Consent records per customer, channel and purpose (transactional, support, marketing), with source and timestamp | M |
| CUS-03 | Follow-up tasks per customer | M |
| CUS-04 | Retention policy and deletion/export per customer | M |
| INB-01 | Unified inbox across website chat, website voice transcripts, email and simulated social channels; channel clearly shown | M |
| INB-02 | AI suggested replies; owner can send, edit, discard | M |
| INB-03 | Automatic replies only where permitted by policy and consent | M |
| INB-04 | Human takeover (AI pauses on that conversation) | M |
| INB-05 | Delivery status and errors displayed truthfully | M |

## 6. Tasks, approvals & automation

| ID | Requirement | Pri |
|---|---|---|
| TSK-01 | Task & Approval Center: pending approvals, completed, failed, warnings, recommendations, integration problems | M |
| TSK-02 | Approve / reject / modify / cancel with full history | M |
| AUT-01 | Automations: trigger, conditions, actions, permissions, failure handling, limits | M |
| AUT-02 | AI can propose automations; they are created **disabled** until owner approval | M |
| AUT-03 | Pause, disable, edit, inspect run history | M |

## 7. Website Builder & e-commerce

| ID | Requirement | Pri |
|---|---|---|
| WEB-01 | Generate personalised sites for service businesses, physical-product stores and digital-product stores | M |
| WEB-02 | At least 3 distinct design proposals with a recommended one and short rationale | M |
| WEB-03 | Conversational editing that changes only affected components | M |
| WEB-04 | Preview (desktop/tablet/mobile) before publishing | M |
| WEB-05 | Draft/published states, immutable versions, diff and rollback | M |
| WEB-06 | SEO settings, sitemap, metadata, structured data | M |
| WEB-07 | Accessibility (WCAG 2.2 AA target) and performance checks run automatically on every version | M |
| WEB-08 | Media library with safe image processing | M |
| WEB-09 | Multilingual sites on request | S |
| WEB-10 | Publishing requires explicit owner approval; MVP publishes to a **local** preview host only | M |
| WEB-11 | Hosting/domain connectors (Hostinger API first; manual DNS workflow for others) | S (docs + simulator M) |
| ECO-01 | Products, categories, variants, prices, images, inventory | M |
| ECO-02 | Shipping zones/rates for physical goods | M |
| ECO-03 | Digital delivery via expiring signed download links | M |
| ECO-04 | Orders with state machine and history; guest checkout | M |
| ECO-05 | Payment provider abstraction; **simulated** provider in MVP; never store card data | M |
| ECO-06 | Idempotent payment-webhook processing; duplicate/invalid notifications handled | M |
| ECO-07 | Shopify connector (read sync of products/orders; write behind approval) | S |

## 8. Voice

| ID | Requirement | Pri |
|---|---|---|
| VOI-01 | WebRTC voice in owner app | M |
| VOI-02 | WebRTC voice widget on generated websites, permissions configured by owner | M |
| VOI-03 | Pipeline: VAD → STT → orchestration → policy → response → streaming TTS | M |
| VOI-04 | Barge-in (interruption), silence handling, clarification, reconnection | M |
| VOI-05 | Serbian STT and TTS meeting measured thresholds ([`13_VOICE_WEBRTC.md`](13_VOICE_WEBRTC.md)) | M |
| VOI-06 | Text fallback whenever voice fails | M |
| VOI-07 | PSTN telephony | L |

## 9. Social & communication connectors

| ID | Requirement | Pri |
|---|---|---|
| COM-01 | Connector framework with capability manifests | M |
| COM-02 | Email (SMTP/IMAP) connector | M (local test server) |
| COM-03 | WhatsApp, Instagram, Facebook, TikTok connectors: simulators + documented real-integration plan | M (sim) / S (real, after approval) |
| COM-04 | Central communication-permission check (consent, type, template, frequency, opt-out, platform rules) before every send | M |
| COM-05 | No bulk sending without explicit owner approval of the specific campaign | M |

## 10. Learning, models, reporting

| ID | Requirement | Pri |
|---|---|---|
| LRN-01 | Record action → outcome → evaluation → candidate lesson → validated lesson workflow | M |
| LRN-02 | Five separated knowledge categories (industry, business, customer, operational learning, rules) | M |
| LRN-03 | Lessons are business-scoped; never shared across tenants | M |
| LRN-04 | Owner can inspect, correct, delete lessons; lessons expire/review | M |
| MDL-01 | Model provider abstraction; owner selects or enables routing; recommendations with reasons | M |
| MDL-02 | No paid model used without approval; cost estimate displayed | M |
| RPT-01 | Dashboard and basic reports (inquiries, orders, response times, AI activity) | M |

## 11. Non-functional

| ID | Requirement |
|---|---|
| NFR-01 | Tenant isolation enforced at DB (RLS) and application layers; tested adversarially |
| NFR-02 | p95 API latency < 300 ms for non-AI endpoints on dev hardware |
| NFR-03 | Voice time-to-first-audio target ≤ 1.2 s end-to-end (stretch ≤ 800 ms) |
| NFR-04 | All consequential operations idempotent with idempotency keys |
| NFR-05 | Structured logs without secrets or unnecessary personal data |
| NFR-06 | Accessibility WCAG 2.2 AA for owner app and generated sites |
| NFR-07 | Test coverage target ≥ 80 % lines on policy, tenancy, payments, consent modules |

## Assumptions, risks, open questions

- Assumes MVP demonstration with simulators is acceptable where real APIs need business verification (Meta, TikTok).
- Risk: requirement volume — mitigated by phase plan in [`02_MVP_SCOPE.md`](02_MVP_SCOPE.md).
- Open questions in [`20_DECISIONS_AND_OPEN_QUESTIONS.md`](20_DECISIONS_AND_OPEN_QUESTIONS.md).

## Acceptance criteria

Owner approves the requirement list and priorities, or marks changes.
