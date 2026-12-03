# 05 — Database Design

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Proposed (logical model) — physical schema finalised in Phase 2 |

## Purpose

Logical data model, tenancy rules and data-lifecycle rules for PostgreSQL.

## 1. Conventions

- Primary keys: UUIDv7 (time-ordered) as `uuid`.
- Every tenant-owned table has `business_id uuid not null` + RLS policy `business_id = current_setting('app.business_id')::uuid`.
- `created_at`, `updated_at` (timestamptz, UTC). Soft delete only where business-justified; personal data uses hard delete.
- Money: `amount_minor bigint` + `currency char(3)` (no floats).
- Enumerations as Postgres enums or check constraints; JSONB only for genuinely document-shaped data (site documents, connector payloads) and always validated by Zod before write.
- Application DB role has **no** `BYPASSRLS`; migrations run with a separate role.

## 2. Entity overview

### Identity & tenancy
| Table | Key fields | Notes |
|---|---|---|
| `owners` | id, email, password_hash (via auth lib), locale, theme | Not tenant-scoped |
| `auth_sessions`, `auth_factors` | — | Managed by auth library |
| `businesses` | id, owner_id, name, modes[], region_settings jsonb, status | RLS by owner |
| `business_settings` | business_id, emergency_stop bool, quiet_hours, defaults | |

### Permissions & audit
| Table | Key fields |
|---|---|
| `agent_settings` | business_id, agent_key, enabled, autonomy_level, restrictions jsonb |
| `permission_rules` | business_id, scope (agent/integration/automation/global), action_type, effect (allow/approval/deny), limits jsonb, conditions jsonb, valid_from/to |
| `action_requests` | id, business_id, requested_by (agent/owner/automation), action_type, params jsonb, idempotency_key, status (pending_policy/needs_approval/approved/rejected/executing/succeeded/failed/cancelled/unverified), policy_decision jsonb, risk_level |
| `approvals` | action_request_id, decided_by, decision, modified_params, decided_at |
| `audit_events` | id, business_id, actor, event_type, subject, data jsonb (redacted), prev_hash, hash — **append-only** (no UPDATE/DELETE grants; hash chain for tamper evidence) |

### Business Brain
| Table | Key fields |
|---|---|
| `brain_facts` | business_id, category, key, value jsonb, status (unverified/confirmed/rejected/outdated), provenance (owner/document/website/research/ai), source_ref, confidence, confirmed_at |
| `brain_documents` | business_id, file_id, parse_status, quarantine_reason |
| `business_rules` | business_id, text, structured jsonb, active |
| `knowledge_chunks` | business_id, source_type, source_id, content, embedding vector, category (industry/business/customer/learning/rule) |

### Customers & communication
| Table | Key fields |
|---|---|
| `customers` | business_id, display_name, status, tags[], notes, retention_until |
| `customer_identities` | customer_id, channel, external_id (phone/email/handle) — unique per business+channel |
| `consents` | customer_id, channel, purpose (transactional/support/marketing), state (granted/withdrawn), source, evidence, recorded_at |
| `conversations` | business_id, customer_id, channel, status (open/waiting/closed), ai_paused, assigned |
| `messages` | conversation_id, direction, author (customer/ai/owner/system), body, delivery_status, external_message_id, error |
| `follow_up_tasks` | business_id, customer_id, due_at, status |

### Tasks & automations
| Table | Key fields |
|---|---|
| `tasks` | business_id, type, title, status, related refs |
| `automations` | business_id, name, trigger jsonb, conditions jsonb, actions jsonb, limits jsonb, state (proposed/disabled/enabled/paused), proposed_by |
| `automation_runs` | automation_id, status, started/finished, error, action_request_ids[] |

### Websites
| Table | Key fields |
|---|---|
| `sites` | business_id, name, type (service/physical_store/digital_store), default_locale, live_version_id |
| `site_versions` | site_id, number, document jsonb (immutable), parent_version_id, created_by, change_summary, quality_report jsonb |
| `site_proposals` | site_id, document jsonb, rationale, recommended bool |
| `media_assets` | business_id, file_id, kind, alt_text, licence, source |
| `domains` | business_id, hostname, provider, verification_state, dns_state, ssl_state |
| `deployments` | site_version_id, target, status, log |

### Commerce
| Table | Key fields |
|---|---|
| `products` | business_id, kind (physical/digital/service), title, description, status |
| `product_variants` | product_id, sku, price_minor, currency, inventory_policy |
| `inventory_levels` | variant_id, location, quantity, reserved |
| `inventory_movements` | variant_id, delta, reason, ref — ledger (quantity derived/reconciled) |
| `categories`, `product_categories` | — |
| `shipping_zones`, `shipping_rates` | — |
| `orders` | business_id, number, status (state machine), customer snapshot (minimal), totals, currency |
| `order_lines` | order_id, variant_id, qty, unit_price_minor |
| `payments` | order_id, provider, provider_ref, status, amount_minor — **no card data ever** |
| `payment_events` | provider, provider_event_id **unique**, payload_hash, processed_at — idempotency |
| `digital_deliveries` | order_line_id, file_id, token_hash, expires_at, download_count, max_downloads |

### Integrations, models, learning, files
| Table | Key fields |
|---|---|
| `integrations` | business_id, connector_key, status, scopes[], health, enabled, last_error |
| `integration_secrets` | integration_id, ciphertext, key_id, nonce — envelope-encrypted |
| `webhook_events` | connector_key, external_id unique, signature_valid, received_at, processed_at |
| `model_settings` | business_id, task_type, provider, model, routing_enabled, approved_paid bool |
| `model_usage` | business_id, provider, model, tokens_in/out, est_cost_minor, task |
| `outcome_records` | business_id, action_request_id, metrics jsonb, collected_at |
| `lessons` | business_id, scope, action, context, outcome, evidence jsonb, confidence, status (candidate/validated/rejected/expired), review_at, expires_at |
| `files` | business_id, storage_key, mime, size, sha256, scan_status |

## 3. Data lifecycle

| Data | Default retention (proposal) | Deletion |
|---|---|---|
| Conversations & messages | 24 months after last activity (configurable) | Hard delete + chunk purge |
| Customers without activity | 24 months | Hard delete |
| Voice audio | **Not stored** by default; transcripts only, 12 months | — |
| Orders & payments | As required by Serbian accounting law (to be confirmed by a professional) | Retained; personal fields minimised |
| Audit events | 24 months; content redacted | Hash chain preserved |
| Model usage | 24 months | — |

Retention values are proposals pending legal review (Q-09).

## 4. Risks

- JSONB site documents growing large → version documents stored compressed; only diffs computed on demand.
- Hash-chained audit log contention → per-business chains.

## Acceptance criteria

- Every tenant table has RLS + an automated cross-tenant test.
- Migration linter rejects tenant tables without `business_id` and policy.

## Open questions

- Q-09 legal retention periods (Serbian accounting/tax law, ZZPL — Serbian personal data protection law).
