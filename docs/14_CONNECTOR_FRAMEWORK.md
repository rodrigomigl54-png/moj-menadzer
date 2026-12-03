# 14 — Connector Framework

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Proposed |

## Purpose

One consistent way to integrate external services, so connectors never advertise unsupported features and every call is permissioned, audited and resilient (Master Prompt §19).

## 1. Connector manifest

```ts
interface ConnectorManifest {
  key: "whatsapp_cloud" | "instagram" | "facebook_pages" | "tiktok" | "email_smtp_imap"
     | "shopify" | "hostinger" | "godaddy" | "namecheap" | "payment_sim" | ...;
  displayName: string;
  auth: { method: "oauth2" | "api_key" | "app_token" | "basic" | "none";
          scopes: string[]; refresh: boolean; revokeUrl?: string };
  capabilities: Capability[];          // each: key, direction(read/write), actionType, verified: boolean
  webhooks: { supported: boolean; verification: "hmac_sha256" | "meta_signature" | ...; events: string[] };
  rateLimits: { description: string; enforcedLocally: RateRule[] };
  requirements: string[];              // e.g. "Meta business verification", "≥ 20 domains"
  pricing: "free" | "free_tier" | "paid" | "unknown" | "not_verified";
  status: "simulated" | "sandbox" | "real_unverified" | "real_verified" | "unsupported";
  limitations: string[];               // shown in UI
}
```

UI only shows capabilities with `verified: true` for the current status; others appear as "nije dostupno" with the documented reason.

## 2. Runtime contract

```ts
interface Connector {
  manifest: ConnectorManifest;
  connect(ctx, authInput): Promise<IntegrationHandle>;
  health(ctx): Promise<HealthStatus>;
  read<C extends ReadCap>(ctx, cap: C, params): Promise<Result>;
  execute(ctx, action: ApprovedAction): Promise<ExecutionResult>;   // only from Action Gateway
  verify(ctx, action, result): Promise<VerificationResult>;
  handleWebhook(rawRequest): Promise<VerifiedEvent | Rejection>;
  revoke(ctx): Promise<void>;
}
```

Every connector ships with a **simulator** implementing the same interface (configurable latency, failures, rate limits, duplicate webhooks, token expiry) used in tests and the MVP demo.

## 3. Cross-cutting behaviour (provided by the framework)

- Credentials in `integration_secrets` (envelope encryption), decrypted only inside the worker at execution time; never logged; never given to models.
- Token refresh with locking; refresh failure → integration `needs_reauth`, owner alerted.
- Timeouts, bounded retries with exponential backoff + jitter for idempotent operations only, circuit breaker per integration, local rate limiting per manifest.
- Webhooks: raw-body signature verification, replay protection (timestamp window + event-id uniqueness), fast 2xx after persisting, processing in worker.
- Health indicators surfaced in Integrations page and dashboard.
- Audit events for connect, revoke, every execute/verify, webhook rejections.

## 4. Feasibility matrix (2026-12-03)

| Connector | Official API | Cost | Key requirements | MVP status |
|---|---|---|---|---|
| Email (SMTP/IMAP) | Standards | Free (provider limits apply) | Owner mailbox credentials or OAuth (Gmail/Outlook OAuth — not verified) | Real against local test server |
| WhatsApp Business Platform (Cloud API) | Yes | **Paid** per business-initiated message by category/market (service messages: conflicting info on free allowance) | Meta business account, phone number, templates approval, 24-h service window | Simulator |
| Instagram (API with Instagram Login / Messaging) | Yes | Free API | Professional account; App Review + Advanced Access for serving other businesses; Meta business verification likely | Simulator |
| Facebook Pages / Messenger | Yes | Not verified | Page admin, App Review | Simulator |
| TikTok Content Posting API | Yes | Free API | App review/audit; explicit user consent per upload | Simulator |
| TikTok Business Messaging | Yes (region-dependent) | Not verified | Region availability for Serbia **unknown** | Not planned until verified |
| Shopify Admin (GraphQL) | Yes | API free; Partner/dev store believed free (not verified) | App install per store | Simulator → dev store (approval) |
| Hostinger | Yes (REST: domains, DNS, VPS) | API free; services paid | API token from account | Simulator → owner account (approval) |
| GoDaddy | Yes | API free; access thresholds changed in 2026 (now 1 domain per official announcement — test) | API key | Docs + simulator |
| Namecheap | Yes | API free; eligibility ≥ 20 domains / $50 balance / $50 spent | IPv4 whitelist | Docs + manual workflow |
| Google Business Profile / Calendar | Yes | Not verified | OAuth, verification | Later |
| Payment providers (Serbia) | Varies | Paid (fees) | Business registration, contract | Simulator |
| Ad platforms (Meta Ads, Google Ads, TikTok Ads) | Yes | Ad spend paid | Developer tokens/review | Simulated metrics, Observe/Recommend only |

## 5. Explicitly not done

No scraping of social platforms, no automation of personal accounts, no session/cookie reuse, no unofficial WhatsApp libraries.

## Acceptance criteria

- Each connector passes the shared connector conformance suite against its simulator (auth, refresh, rate limit, webhook signature, duplicate, timeout, revoke).
- UI never shows unverified capabilities as available.

## Open questions

- Q-20 which real integration to unlock first after MVP (recommendation: email → Shopify dev store → Hostinger DNS → Meta).
