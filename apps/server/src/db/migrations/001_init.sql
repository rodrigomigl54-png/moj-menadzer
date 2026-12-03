-- Moj Menadžer — initial schema
-- Tenancy: every tenant table has business_id and an RLS policy bound to the
-- transaction-local setting app.business_id. The application connects as mm_app
-- (NOBYPASSRLS, not table owner), so RLS always applies to it.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION app_business_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.business_id', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION app_owner_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.owner_id', true), '')::uuid $$;

-- ───────────────────────── identity (global, not tenant-scoped) ─────────────
CREATE TABLE owners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email) AND length(email) <= 254),
  password_hash text NOT NULL,
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 120),
  locale text NOT NULL DEFAULT 'sr-Latn',
  theme text NOT NULL DEFAULT 'system' CHECK (theme IN ('light','dark','system')),
  failed_logins int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  last_auth_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  ip text,
  user_agent text
);
CREATE INDEX ON sessions(owner_id);

-- ───────────────────────── businesses (tenants) ─────────────────────────────
CREATE TABLE businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  modes text[] NOT NULL DEFAULT '{}',
  industry text NOT NULL DEFAULT 'general',
  region jsonb NOT NULL DEFAULT '{}'::jsonb,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  emergency_stop boolean NOT NULL DEFAULT false,
  emergency_stop_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON businesses(owner_id);
ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
CREATE POLICY businesses_tenant ON businesses
  USING (owner_id = app_owner_id() OR id = app_business_id())
  WITH CHECK (owner_id = app_owner_id());

-- Helper to create the standard tenant policy
CREATE OR REPLACE FUNCTION mm_enable_tenant_rls(tbl regclass) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', tbl);
  EXECUTE format('CREATE POLICY tenant_isolation ON %s USING (business_id = app_business_id()) WITH CHECK (business_id = app_business_id())', tbl);
END $$;

-- ───────────────────────── permissions, actions, audit ──────────────────────
CREATE TABLE agent_settings (
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  agent_key text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  autonomy text NOT NULL CHECK (autonomy IN ('observe','recommend','autonomous')),
  allowed_actions text[],
  limits jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, agent_key)
);
SELECT mm_enable_tenant_rls('agent_settings');

CREATE TABLE permission_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  scope_type text NOT NULL CHECK (scope_type IN ('global','agent','integration','automation')),
  scope_key text,
  action_type text NOT NULL,
  effect text NOT NULL CHECK (effect IN ('allow','require_approval','deny')),
  limits jsonb NOT NULL DEFAULT '{}'::jsonb,
  active boolean NOT NULL DEFAULT true,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('permission_rules');

CREATE TABLE action_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  actor_type text NOT NULL CHECK (actor_type IN ('owner','agent','automation','system','visitor')),
  actor_id text NOT NULL,
  action_type text NOT NULL,
  params jsonb NOT NULL,
  rationale text,
  idempotency_key text NOT NULL,
  status text NOT NULL CHECK (status IN ('needs_approval','approved','rejected','denied','executing','succeeded','unverified','failed','cancelled','expired')),
  risk text NOT NULL,
  derived_from_untrusted boolean NOT NULL DEFAULT false,
  decision jsonb NOT NULL DEFAULT '{}'::jsonb,
  result jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  executed_at timestamptz,
  expires_at timestamptz,
  UNIQUE (business_id, idempotency_key)
);
CREATE INDEX ON action_requests(business_id, status, created_at DESC);
SELECT mm_enable_tenant_rls('action_requests');

CREATE TABLE audit_events (
  id bigserial PRIMARY KEY,
  business_id uuid,
  owner_id uuid,
  actor_type text NOT NULL,
  actor_id text,
  event_type text NOT NULL,
  subject_type text,
  subject_id text,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  prev_hash text,
  hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON audit_events(business_id, id DESC);
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_tenant ON audit_events
  USING (business_id = app_business_id() OR (business_id IS NULL AND owner_id = app_owner_id()))
  WITH CHECK (business_id = app_business_id() OR (business_id IS NULL AND owner_id = app_owner_id()));
CREATE OR REPLACE FUNCTION mm_forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'table % is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW EXECUTE FUNCTION mm_forbid_mutation();

-- ───────────────────────── Business Brain ───────────────────────────────────
CREATE TABLE brain_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  category text NOT NULL,
  key text NOT NULL,
  value jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('unverified','confirmed','rejected','outdated')),
  provenance text NOT NULL CHECK (provenance IN ('owner','document','website','research','ai','onboarding')),
  source_ref text,
  confidence real,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON brain_facts(business_id, category, status);
SELECT mm_enable_tenant_rls('brain_facts');

CREATE TABLE brain_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  filename text NOT NULL,
  mime text NOT NULL,
  size int NOT NULL,
  sha256 text NOT NULL,
  storage_key text NOT NULL,
  parse_status text NOT NULL CHECK (parse_status IN ('parsed','quarantined','unsupported','failed')),
  quarantine_reason text,
  extracted_text text,
  created_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('brain_documents');

CREATE TABLE business_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 2000),
  kind text NOT NULL DEFAULT 'instruction' CHECK (kind IN ('instruction','restriction')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('business_rules');

-- Global, curated, read-only industry knowledge (category 1: public knowledge)
CREATE TABLE industry_knowledge (
  id serial PRIMARY KEY,
  industry text NOT NULL,
  topic text NOT NULL,
  content text NOT NULL,
  source text NOT NULL
);

-- ───────────────────────── customers & communication ───────────────────────
CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
  email text,
  phone text,
  status text NOT NULL DEFAULT 'lead' CHECK (status IN ('lead','active','vip','inactive','blocked')),
  tags text[] NOT NULL DEFAULT '{}',
  notes text NOT NULL DEFAULT '',
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON customers(business_id, status);
SELECT mm_enable_tenant_rls('customers');

CREATE TABLE customer_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  channel text NOT NULL,
  external_id text NOT NULL,
  UNIQUE (business_id, channel, external_id)
);
SELECT mm_enable_tenant_rls('customer_identities');

CREATE TABLE consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  channel text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('transactional','support','marketing')),
  state text NOT NULL CHECK (state IN ('granted','withdrawn')),
  source text NOT NULL,
  evidence text,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON consents(business_id, customer_id, channel, purpose, recorded_at DESC);
SELECT mm_enable_tenant_rls('consents');

CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES customers(id) ON DELETE CASCADE,
  channel text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','waiting_customer','waiting_owner','closed')),
  ai_paused boolean NOT NULL DEFAULT false,
  subject text,
  last_inbound_at timestamptz,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON conversations(business_id, last_message_at DESC);
SELECT mm_enable_tenant_rls('conversations');

CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('inbound','outbound')),
  author text NOT NULL CHECK (author IN ('customer','ai','owner','system','automation')),
  body text NOT NULL CHECK (length(body) <= 5000),
  message_type text NOT NULL DEFAULT 'customer_requested',
  delivery_status text NOT NULL DEFAULT 'received' CHECK (delivery_status IN ('received','queued','sent','delivered','read','failed','blocked')),
  external_id text,
  error text,
  action_request_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON messages(conversation_id, created_at);
SELECT mm_enable_tenant_rls('messages');

CREATE TABLE followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES customers(id) ON DELETE CASCADE,
  title text NOT NULL,
  due_at timestamptz,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('followups');

CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('approval','warning','failure','recommendation','integration','incident','todo')),
  title text NOT NULL,
  detail text NOT NULL DEFAULT '',
  severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('info','warning','critical')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','dismissed')),
  ref_type text,
  ref_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON tasks(business_id, status, created_at DESC);
SELECT mm_enable_tenant_rls('tasks');

-- ───────────────────────── integrations & jobs ──────────────────────────────
CREATE TABLE integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  connector_key text NOT NULL,
  mode text NOT NULL DEFAULT 'simulator' CHECK (mode IN ('simulator','local')),
  enabled boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'connected_simulated',
  secret_enc text,
  health jsonb NOT NULL DEFAULT '{}'::jsonb,
  sim_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, connector_key)
);
SELECT mm_enable_tenant_rls('integrations');

CREATE TABLE webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  source text NOT NULL,
  external_event_id text NOT NULL,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  UNIQUE (source, external_event_id)
);
SELECT mm_enable_tenant_rls('webhook_events');

CREATE TABLE jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  kind text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed','dead','cancelled')),
  attempts int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 3,
  run_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON jobs(status, run_at);
SELECT mm_enable_tenant_rls('jobs');

CREATE TABLE events (
  id bigserial PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  type text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON events(business_id, type, created_at DESC);
SELECT mm_enable_tenant_rls('events');

-- ───────────────────────── websites ─────────────────────────────────────────
CREATE TABLE media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  filename text NOT NULL,
  mime text NOT NULL CHECK (mime IN ('image/png','image/jpeg','image/webp')),
  size int NOT NULL,
  sha256 text NOT NULL,
  storage_key text NOT NULL,
  alt_text text NOT NULL DEFAULT '',
  licence text NOT NULL DEFAULT 'owner-provided',
  created_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('media_assets');

CREATE TABLE sites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  site_type text NOT NULL CHECK (site_type IN ('service','physical_store','digital_store')),
  draft_version_id uuid,
  published_version_id uuid,
  preview_token text NOT NULL DEFAULT encode(gen_random_bytes(18), 'hex'),
  voice_enabled boolean NOT NULL DEFAULT false,
  chat_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('sites');

CREATE TABLE site_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  number int NOT NULL,
  document jsonb NOT NULL,
  parent_id uuid,
  created_by text NOT NULL,
  change_summary text NOT NULL,
  quality jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (site_id, number)
);
SELECT mm_enable_tenant_rls('site_versions');
CREATE TRIGGER site_versions_immutable BEFORE UPDATE ON site_versions FOR EACH ROW EXECUTE FUNCTION mm_forbid_mutation();

CREATE TABLE site_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL,
  site_type text NOT NULL,
  direction_key text NOT NULL,
  document jsonb NOT NULL,
  rationale text NOT NULL,
  recommended boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('site_proposals');

CREATE TABLE deployments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  version_id uuid NOT NULL,
  target text NOT NULL DEFAULT 'local_simulated',
  status text NOT NULL CHECK (status IN ('succeeded','failed','rolled_back')),
  log jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('deployments');

-- ───────────────────────── commerce ─────────────────────────────────────────
CREATE TABLE product_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text NOT NULL,
  UNIQUE (business_id, slug)
);
SELECT mm_enable_tenant_rls('product_categories');

CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('physical','digital','service')),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
  slug text NOT NULL,
  description text NOT NULL DEFAULT '',
  price_minor bigint NOT NULL CHECK (price_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'RSD',
  category_id uuid REFERENCES product_categories(id) ON DELETE SET NULL,
  image_media_id uuid REFERENCES media_assets(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','archived')),
  sku text,
  weight_grams int CHECK (weight_grams IS NULL OR weight_grams >= 0),
  track_inventory boolean NOT NULL DEFAULT true,
  digital_content text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, slug)
);
SELECT mm_enable_tenant_rls('products');

CREATE TABLE inventory_levels (
  product_id uuid PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  on_hand int NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  reserved int NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  CHECK (reserved <= on_hand)
);
SELECT mm_enable_tenant_rls('inventory_levels');

CREATE TABLE inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('adjustment','reserve','release','sale','return')),
  delta int NOT NULL,
  reason text NOT NULL,
  ref text,
  created_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('inventory_movements');

CREATE TABLE shipping_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  countries text[] NOT NULL
);
SELECT mm_enable_tenant_rls('shipping_zones');

CREATE TABLE shipping_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  zone_id uuid NOT NULL REFERENCES shipping_zones(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('flat','free_over','weight','pickup')),
  amount_minor bigint NOT NULL DEFAULT 0 CHECK (amount_minor >= 0),
  threshold_minor bigint,
  per_kg_minor bigint,
  active boolean NOT NULL DEFAULT true
);
SELECT mm_enable_tenant_rls('shipping_rates');

CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  number int NOT NULL,
  status text NOT NULL,
  customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  customer_name text NOT NULL,
  customer_email text,
  customer_phone text,
  shipping_address jsonb,
  shipping_rate_id uuid,
  subtotal_minor bigint NOT NULL,
  shipping_minor bigint NOT NULL DEFAULT 0,
  total_minor bigint NOT NULL,
  currency char(3) NOT NULL,
  payment_method text NOT NULL CHECK (payment_method IN ('card_sim','cod')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, number)
);
SELECT mm_enable_tenant_rls('orders');

CREATE TABLE order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  name text NOT NULL,
  kind text NOT NULL,
  qty int NOT NULL CHECK (qty > 0 AND qty <= 100),
  unit_price_minor bigint NOT NULL
);
SELECT mm_enable_tenant_rls('order_lines');

CREATE TABLE order_events (
  id bigserial PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status text,
  to_status text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('order_events');

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  provider text NOT NULL,
  provider_ref text NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('pending','succeeded','failed','refunded','cancelled')),
  amount_minor bigint NOT NULL,
  currency char(3) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('payments');

CREATE TABLE payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  provider text NOT NULL,
  provider_event_id text NOT NULL,
  payload_hash text NOT NULL,
  outcome text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_event_id)
);
SELECT mm_enable_tenant_rls('payment_events');

CREATE TABLE digital_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  max_downloads int NOT NULL DEFAULT 5,
  download_count int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('digital_deliveries');

-- ───────────────────────── automation, learning, marketing, social ─────────
CREATE TABLE automations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  trigger jsonb NOT NULL,
  conditions jsonb NOT NULL DEFAULT '[]'::jsonb,
  actions jsonb NOT NULL,
  limits jsonb NOT NULL DEFAULT '{}'::jsonb,
  state text NOT NULL CHECK (state IN ('proposed','disabled','enabled','paused')),
  proposed_by text NOT NULL,
  rationale text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('automations');

CREATE TABLE automation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  automation_id uuid NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
  event jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('succeeded','partial','failed','skipped','blocked')),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('automation_runs');

CREATE TABLE outcome_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  subject_type text NOT NULL,
  subject_id text NOT NULL,
  metric text NOT NULL,
  successes int NOT NULL CHECK (successes >= 0),
  trials int NOT NULL CHECK (trials >= 0 AND successes <= trials),
  period text NOT NULL,
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  simulated boolean NOT NULL DEFAULT false,
  observed_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('outcome_records');

CREATE TABLE lessons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  title text NOT NULL,
  scope text NOT NULL,
  action text NOT NULL,
  context text NOT NULL,
  outcome text NOT NULL,
  evidence jsonb NOT NULL,
  confidence text NOT NULL CHECK (confidence IN ('low','medium','high')),
  status text NOT NULL CHECK (status IN ('observation','candidate','validated','rejected','expired')),
  recommendation text NOT NULL,
  review_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('lessons');

CREATE TABLE campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  goal text NOT NULL,
  channel text NOT NULL,
  audience text NOT NULL DEFAULT '',
  content text NOT NULL DEFAULT '',
  budget_minor bigint NOT NULL DEFAULT 0 CHECK (budget_minor >= 0),
  status text NOT NULL CHECK (status IN ('draft','planned','running_simulated','completed_simulated','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('campaigns');

CREATE TABLE social_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('instagram','facebook','tiktok')),
  content text NOT NULL CHECK (length(content) BETWEEN 1 AND 2200),
  status text NOT NULL CHECK (status IN ('draft','pending_approval','published_simulated','failed','rejected')),
  external_id text,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
SELECT mm_enable_tenant_rls('social_posts');

-- ───────────────────────── AI ───────────────────────────────────────────────
CREATE TABLE model_settings (
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  task_type text NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  PRIMARY KEY (business_id, task_type)
);
SELECT mm_enable_tenant_rls('model_settings');

CREATE TABLE ai_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  channel text NOT NULL DEFAULT 'manager',
  role text NOT NULL CHECK (role IN ('owner','assistant')),
  content text NOT NULL,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON ai_messages(business_id, created_at);
SELECT mm_enable_tenant_rls('ai_messages');

CREATE TABLE voice_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  surface text NOT NULL CHECK (surface IN ('app','website')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended','failed')),
  turns jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
SELECT mm_enable_tenant_rls('voice_sessions');

-- ───────────────────────── system lookups (SECURITY DEFINER) ────────────────
-- Narrow functions that resolve a tenant from a public identifier. They return
-- only ids; all subsequent reads happen under RLS with app.business_id set.
CREATE OR REPLACE FUNCTION sys_site_by_slug(p_slug text)
RETURNS TABLE(site_id uuid, business_id uuid) LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ SELECT id, business_id FROM sites WHERE slug = p_slug $$;

CREATE OR REPLACE FUNCTION sys_payment_by_ref(p_ref text)
RETURNS TABLE(payment_id uuid, business_id uuid) LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ SELECT id, business_id FROM payments WHERE provider_ref = p_ref $$;

CREATE OR REPLACE FUNCTION sys_delivery_by_token(p_hash text)
RETURNS TABLE(delivery_id uuid, business_id uuid) LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ SELECT id, business_id FROM digital_deliveries WHERE token_hash = p_hash $$;

CREATE OR REPLACE FUNCTION sys_integration_business(p_id uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ SELECT business_id FROM integrations WHERE id = p_id $$;

CREATE OR REPLACE FUNCTION sys_claim_jobs(p_limit int)
RETURNS TABLE(id uuid, business_id uuid, kind text, payload jsonb, attempts int, max_attempts int)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE jobs j SET status = 'running', attempts = j.attempts + 1
  WHERE j.id IN (SELECT id FROM jobs WHERE status = 'queued' AND run_at <= now()
                 ORDER BY run_at LIMIT p_limit FOR UPDATE SKIP LOCKED)
  RETURNING j.id, j.business_id, j.kind, j.payload, j.attempts, j.max_attempts $$;

CREATE OR REPLACE FUNCTION sys_businesses_with_enabled_schedules()
RETURNS TABLE(business_id uuid) LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ SELECT DISTINCT business_id FROM automations WHERE state = 'enabled' AND trigger->>'type' = 'schedule.daily' $$;

-- ───────────────────────── grants ───────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO mm_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO mm_app;
REVOKE UPDATE, DELETE ON audit_events FROM mm_app;
REVOKE UPDATE ON site_versions FROM mm_app;
REVOKE INSERT, UPDATE, DELETE ON industry_knowledge FROM mm_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO mm_app;
REVOKE EXECUTE ON FUNCTION mm_enable_tenant_rls(regclass) FROM mm_app, PUBLIC;
