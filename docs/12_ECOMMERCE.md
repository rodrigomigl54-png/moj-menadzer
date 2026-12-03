# 12 — E-commerce

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Proposed |

## Purpose

Catalogue, inventory, shipping, orders, payments abstraction, digital delivery and Shopify integration (Master Prompt §8.7–8.8).

## 1. Catalogue & inventory

- Products (physical / digital / service), variants with SKU and price (`amount_minor`, currency), categories, images (media library), status (draft/active/archived).
- Inventory as a **ledger** of movements (sale, return, adjustment, reservation) with derived on-hand quantity; reservations at checkout with expiry; negative stock prevented by DB constraint unless backorder enabled.
- Price changes are consequential actions (approval by default).

## 2. Shipping

Zones (Serbia by default; regions configurable), rate types: flat, weight-based, free-over-threshold, local pickup. Calculation is a pure function with exhaustive tests. Courier integrations (e.g. Serbian courier APIs) are future connectors — not verified.

## 3. Orders

State machine: `draft → pending_payment → paid → fulfilling → shipped → delivered → completed`, plus `cancelled`, `refund_pending`, `refunded`, `payment_failed`. Transitions are validated; illegal transitions rejected and logged. Guest checkout with minimal data (name, contact, address only for physical goods). Customer accounts deferred; `customers` table already links orders so accounts can be added later.

## 4. Payments

### Abstraction

```ts
interface PaymentProvider {
  createCheckout(order, returnUrls): Promise<{ redirectUrl, providerRef }>; // hosted checkout
  verifyWebhook(rawBody, headers): VerifiedEvent | Rejection;               // signature check
  getPaymentStatus(providerRef): Promise<PaymentStatus>;                    // reconciliation
  refund(providerRef, amount): Promise<RefundResult>;                       // approval-gated
}
```

- **Hosted / redirect checkout only**; the platform never sees card numbers or CVV (keeps PCI scope minimal).
- Webhooks: signature verification, `provider_event_id` uniqueness (duplicates ignored), amount/currency cross-checked with order, out-of-order events handled by state machine, periodic reconciliation by polling status.
- Refunds and payment configuration: **always** owner approval.

### Provider landscape for Serbia (status 2026-12-03)

| Option | Status | Notes |
|---|---|---|
| Simulated provider | **MVP** | Full behaviour incl. failures, duplicates, delays |
| Serbian bank e-commerce acquiring (Banca Intesa, Raiffeisen RaiAccept, ProCredit, others) | Exists — secondary sources | Requires registered Serbian business, contract, fees unknown; supports DinaCard in some cases |
| Regional PSPs (e.g. those used by Serbian shops) | Not verified | Research in Phase 5 |
| Stripe | **Not confirmed for Serbian merchants** (likely unsupported) | Do not plan on it |
| PayPal | Not verified for receiving payments by Serbian businesses | Research |
| Merchant-of-record platforms (for digital goods) | Not verified | Could suit digital products; fees apply |
| Cash on delivery (pouzećem) | No integration needed | Very common in Serbia; supported as payment method "COD" |

No provider is activated without approval (D-08).

## 5. Digital products

Files stored privately; after `paid`, a delivery record with a random token (stored hashed), expiry (default 72 h) and max downloads (default 5); downloads streamed through the API with access checks; re-issue by owner.

## 6. Shopify connector

| Item | Finding |
|---|---|
| API | Shopify Admin API — **GraphQL** (REST is legacy; new public apps must use GraphQL since 2025-04-01) — verified |
| App type | Custom app per store (owner installs) or public app (requires Shopify review). MVP: custom/dev-store app |
| Capabilities planned | Read products, inventory, orders, shop info; write products/inventory behind approval; webhooks (orders/create, products/update) with HMAC verification |
| Cost | Shopify Partner account and development stores — believed free; **not verified** |
| Status | Simulator in MVP; real dev-store test after approval (D-09) |

## Acceptance criteria

- Tests: product creation, inventory changes and races (concurrent checkouts), shipping calculations, order transitions, digital delivery expiry, payment failure, duplicate webhook, forged webhook, amount mismatch, unauthorised refund attempt (agent and automation).

## Open questions

- D-08 real payment provider; D-09 Shopify dev store; Q-19 VAT/fiscalisation requirements (Serbian e-fiscalisation may apply to some sales — must be clarified by an accountant before real sales).
