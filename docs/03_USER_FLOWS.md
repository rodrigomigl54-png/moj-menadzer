# 03 — User Flows

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Draft — awaiting owner review |

## Purpose

Describe the main end-to-end flows, including failure branches. Each flow becomes an E2E test scenario (IDs `UF-xx`).

## UF-01 Sign-up and first business

1. Owner registers (email + password; email verified via local mail catcher in dev).
2. Optional TOTP setup (strongly recommended banner).
3. "Create business" → name, business mode(s), country/region (defaults: Serbia, RSD, `sr-Latn-RS`, Europe/Belgrade).
4. Business profile created as a new tenant; owner lands on Overview with an onboarding checklist.

Failure: email already used → generic message (no account enumeration). Weak password → rejected with guidance.

## UF-02 AI onboarding (Business Brain)

1. AI Manager starts a Serbian conversation: what the business does, services/products, prices, hours, location, audience, tone.
2. Owner may upload documents (price list PDF, menu, brochure) and give the URL of the existing website/social pages.
3. System extracts **candidate facts**, each with provenance and status `unverified`.
4. Review screen groups candidates by category; owner confirms, edits or rejects; conflicts (e.g. two different opening hours) are highlighted, never silently resolved.
5. Confirmed facts become usable as business truth.

Failure: document parsing fails or file is suspicious → file quarantined, owner informed, no partial import. Website unreachable → reported; onboarding continues.

## UF-03 Ask the AI Manager to do something

1. Owner: "Pošalji podsetnik klijentima koji imaju termin sutra."
2. Manager plans: Customer Management agent finds appointments (simulated calendar) → Communication agent drafts messages.
3. Manager creates an **Action Request** (`message.send`, channel, recipients, message type `transactional/reminder`).
4. Policy engine evaluates: agent enabled? action allowed? autonomy level? consent per recipient? frequency limits? quiet hours? emergency stop?
5. Outcomes:
   - `allow` → executed → delivery statuses read back → report "12 poslato, 1 neuspešno (nevažeći broj)".
   - `require_approval` → item in Task & Approval Center with preview, recipients, reasons; owner approves/edits/rejects.
   - `deny` → Manager explains which rule blocked it and how the owner could change it (never changes it itself).

## UF-04 Create a website

1. Owner: "Napravi mi sajt" (or Websites & Stores → New).
2. Builder reads confirmed Brain facts; asks for missing essentials (e.g. no services listed).
3. Generates **3 design proposals** (different structure/visual direction), one marked recommended, each with a 2–3 sentence rationale and preview thumbnails (desktop/mobile).
4. Owner chooses one → full draft site generated → automated quality gates (a11y, SEO, performance, broken links, content checks against Brain).
5. Owner previews on device sizes; requests changes conversationally (UF-05).
6. Owner presses Publish → Action Request `site.publish` → always requires approval → published to the **local** host in MVP; version marked live.

Failure: quality gate fails → issues listed, publish blocked until fixed or owner explicitly overrides non-critical warnings (critical a11y errors cannot be overridden).

## UF-05 Conversational website edit

1. Owner: "Dodaj sekciju sa cenama posle usluga."
2. Builder resolves target page and position; generates a **patch** (add `pricing` section with prices from confirmed facts).
3. Patch validated against schema; new draft version created; diff shown (only affected sections highlighted).
4. Owner accepts or undoes; published site unchanged until next publish.

Ambiguity ("promeni boje") → Builder proposes 2–3 palettes based on brand facts and asks.

## UF-06 Rollback

Versions list → select previous version → preview → "Vrati" → creates a **new** version identical to the chosen one (history never rewritten) → publish requires approval as usual.

## UF-07 Customer contacts business via website voice

1. Visitor clicks the voice button; sees a notice that they are talking to an AI assistant and how data is used; consents to microphone.
2. WebRTC session joins a room; voice agent greets in Serbian.
3. Visitor asks about prices/hours → answers only from confirmed facts; unknown → "Nemam tu informaciju, mogu da prosledim pitanje vlasniku."
4. Visitor wants a booking/inquiry → agent collects details (minimal data) → creates inquiry in Inbox → confirms to visitor what will happen next (no false promise).
5. Handoff: if owner is available and enabled live takeover, transfer; otherwise create follow-up task.

Failure: STT confidence low → ask to repeat; network drop → reconnect within 10 s with context, else offer text chat; TTS failure → switch to text captions.

## UF-08 Inbox reply with consent check

Message arrives (simulated WhatsApp) → customer matched or created → AI suggests reply → owner sends or (if allowed) auto-reply → consent/window rules checked (e.g. 24-hour service window for WhatsApp) → delivery status shown.

## UF-09 Automation proposal

AI detects pattern (owner manually sends a thank-you after each order) → proposes automation (trigger `order.completed`, action `message.send` template, limits) → created **disabled** → owner reviews, edits, enables → runs logged; failures create incidents.

## UF-10 Emergency stop

Owner presses "Zaustavi sve" (always visible) → all agents, automations and outbound sends halted immediately (policy denies everything except read-only owner views) → running jobs cancelled where possible, otherwise marked "interrupted" → owner sees a report → resume requires explicit action per scope.

## UF-11 Delete knowledge / customer

Owner deletes a fact or customer → record deleted, derived embeddings and caches purged, audit entry kept without the deleted content → confirmation states what was deleted and what is retained (e.g. legally required order records).

## Assumptions, risks, acceptance criteria, open questions

- Calendar/booking is simulated in MVP (no real calendar connector decided — Q-11).
- Each flow has an E2E test before the owning phase is complete.
- Open: whether live human takeover of voice calls is needed in MVP (Q-12).
