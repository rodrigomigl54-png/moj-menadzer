# 15 — Social Media & Business Communication

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Proposed |

## Purpose

Rules and mechanisms for every outbound communication: classification, consent, platform rules, limits, and the Unified Inbox (Master Prompt §6.5, §11).

## 1. Message classification

Every outbound message carries a type, set by the system from context (not by the model alone) and checked:

| Type | Example | Consent basis (proposal, legal review pending) |
|---|---|---|
| `customer_requested` | Reply to an inquiry | Conversation initiated by customer |
| `transactional` | Order confirmation, shipping update | Necessary for order performance |
| `support` | Answering a complaint | Customer contact |
| `reminder` | Appointment tomorrow | Booking relationship + channel permission |
| `follow_up` | "Da li ste zadovoljni uslugom?" | Explicit or legitimate-interest basis — **treated as needing consent in MVP** |
| `promotional` / `offer` | Discount campaign | **Explicit marketing consent** per channel; opt-out in every message |

Promotional content inside a "transactional" message is detected (classifier + rules) and re-classified — no disguising.

## 2. Consent & permission engine

Before any send, `consent.check(recipient, channel, type)` evaluates:

1. Channel integration enabled and healthy.
2. Recipient identity verified for that channel (no guessing recipients).
3. Consent state for (channel, purpose); opt-out → deny.
4. Platform rules: e.g. WhatsApp — outside 24-h customer service window only approved templates; template category must match message type.
5. Frequency limits per recipient and per business (owner-configured, safe defaults).
6. Quiet hours (default 21:00–09:00 local).
7. Bulk detection: > N recipients (default 10) or any promotional send → requires campaign approval with recipient list preview.
8. Duplicate suppression (same content to same recipient within window).

Opt-out keywords in Serbian and English ("STOP", "ODJAVA", "ne želim više poruke"…) processed automatically → consent withdrawn → confirmation sent once (if platform allows).

## 3. Unified Inbox

- Conversations per customer per channel; channel badge always visible.
- Statuses: open / waiting for customer / waiting for owner / closed.
- AI suggested replies grounded in confirmed facts; automatic replies only if policy + consent allow.
- Human takeover sets `ai_paused` on the conversation.
- Delivery status from connector (sent/delivered/read/failed) shown truthfully; failures create tasks.

## 4. Social publishing

Social Media agent drafts posts (text, image from media library) → approval → publish via connector (simulated in MVP). Analytics read-only.

## 5. Legal note

Serbian law on personal data protection (ZZPL) and electronic communications/marketing rules apply; specifics (e.g. retention, consent wording) must be reviewed by a qualified lawyer before real customer use (Q-09).

## Acceptance criteria

Tests: incoming/outgoing messages, consent validation, opt-out handling, platform window rules, failed delivery, duplicate sending, unauthorised bulk attempt by agent and by automation, wrong-recipient protection, rate limits.

## Open questions

- Q-09 legal review; Q-21 default frequency limits.
