# Website Builder — file and component map

Companion to [`WEBSITE_BUILDER_DEEP_DIAGNOSTIC.md`](./WEBSITE_BUILDER_DEEP_DIAGNOSTIC.md). Line counts were taken on 2026-12-04 from branch `claude/nice-cray-fodtt3`, based on `main` 901e370. All paths are relative to the repository root.

## 1. Core engine (pure TypeScript: no database, no network)

The demo runs these files in the browser as well, unchanged.

| File | Lines | Responsibility |
|---|---:|---|
| `apps/server/src/modules/sites/schema.ts` | 46 | Zod `SiteDoc` v1, the single source of truth for a site. It defines `siteType` (`service`, `physical_store`, `digital_store`), `lang`, `meta`, `theme` (colors, fonts enum, radius, scale, density, art enum, direction, mode), `pages[]` (at most 8) → `sections[]` (at most 20), `features` (cart, chat, voice). It also holds the 12 `SECTION_TYPES`, `VARIANTS` per type, and Serbian names (`SECTION_SR`). Section props are a **closed** (`.strict()`) object |
| `apps/server/src/modules/sites/design.ts` | 89 | Design system. Covers WCAG luminance and contrast (`contrast`, `ensureContrast`), `normalizeTheme`, 8 hardcoded `DIRECTIONS` (palette, fonts, radius, density, art, default hero and services variants, and the list of industries each one fits), `buildTheme(direction, brandColor)`, `FONT_STACKS` (system fonts only, no web fonts), and `artSvg` (deterministic decorative SVG: blobs, rings, grid, waves, stripes, using a seeded LCG) |
| `apps/server/src/modules/sites/generator.ts` | 81 | `generateSite` and `generateProposals`. It maps `BrainSnapshot` + direction + `variantIndex` to a `SiteDoc`. It uses fixed copy for 8 industries (`INDUSTRY_COPY`), 3 fixed home-page section orders per site family (service vs. store), and fixed extra pages (usluge/prodavnica, kontakt, uslovi) |
| `apps/server/src/modules/sites/render.ts` | 165 | `renderPage` and `renderSection` build the site HTML as a string. The page carries one inline `<style>` block (CSS custom properties from the theme), JSON-LD, OG and meta tags, and the cart and chat widget markup. `renderCheckoutMain` renders the cart and checkout page |
| `apps/server/src/modules/sites/editor.ts` | 135 | `parseInstruction` is a rule-based Serbian NL → `PatchOp[]` parser built on regexes. `applyOps` applies the ops to a deep clone and then validates the whole document again with `siteDocSchema` |
| `apps/server/src/modules/brain/snapshot.ts` | — | The `BrainSnapshot` type, which is the generator's only input (name, industry, tagline, description, services, hours, address, phone, email, policies, faq, brand, facts) |

## 2. Server integration (database, HTTP, policy)

| File | Lines | Responsibility |
|---|---:|---|
| `apps/server/src/modules/sites/sites.ts` | 267 | Owner API routes and gateway executors: `site.draft.create`, `site.patch`, `site.rollback`, and `site.publish` (with a quality pre-check). It also handles proposal storage and rendering, `renderSiteHtml` (loads the brain snapshot and products for **every** render), the `/edit` NL endpoint (with `dryRun`), unpublish, site settings, and the media library upload (magic-byte check) |
| `apps/server/src/modules/sites/quality.ts` | 51 | `qualityCheck`. Errors block publishing; warnings are informational. It checks WCAG contrast (3 pairs), SEO title and description length, empty pages, missing H1, placeholders, empty about text, image alt text, facts that are no longer confirmed, products, shipping, the terms page, and policies |
| `apps/server/src/modules/sites/host.ts` | 186 | Separate Fastify app on `:4100`, the local "hosting" simulator. Routes `/s/:slug/*` (published) and `/p/:token/*` (draft preview) serve pages, sitemap.xml, robots.txt, media, chat (deterministic responder), inquiry, cart quote, checkout, order status page, digital download and voice offer. It sets a strict CSP and rate limits |
| `apps/server/public/site.js` | 104 | Client script on generated sites: cart in `localStorage`, quote/checkout calls, chat widget, inquiry form, voice button |
| `apps/server/src/modules/commerce/commerce.ts` | 392 | Cart pricing, `placeOrder` (stock reservation), payment **simulator** (`/pay-sim`, HMAC-signed webhook), order state machine, digital delivery tokens (72 h, max downloads), shipping rates |
| `apps/server/src/modules/ai/manager.ts` | — | Deterministic "AI manager". It can call `createProposals` and `parseInstruction` from chat commands (rule-based intent matching) |
| `apps/server/src/db/migrations/001_init.sql` | — | Tables `sites`, `site_versions` (a trigger makes them **immutable**), `site_proposals`, `deployments`, `media_assets`, `products`, `inventory_levels`, `orders`, `digital_deliveries`, `shipping_*`, all with tenant RLS |

## 3. Owner UI (full-stack app)

| File | Lines | Responsibility |
|---|---:|---|
| `apps/web/src/pages/Website.tsx` | 95 | Proposals grid (3 iframes) → create draft → editor. The editor has an NL instruction box with "preview" (dryRun) and "apply", a device-width preview iframe reloaded via `nonce`, the version list with rollback, quality issues, publish/unpublish, and chat/voice toggles |

## 4. Static demo (GitHub Pages build, no backend)

| File | Lines | Responsibility |
|---|---:|---|
| `apps/web/src/demo/site.ts` | 172 | Adapter that reuses the server engine in the browser. `demoize` removes cart and payment, adds FAQ and policies, and adds `{{naziv}}`/`{{slogan}}`/`{{opis}}`/`{{grad}}` tokens. It also holds `withLiveData`, a local quality check, and `command` (NL editing through `parseInstruction`, ignoring `setFeature`) |
| `apps/web/src/demo/pages/Builder.tsx` | 281 | Demo builder UI: proposals, editor form (headings, texts, sections, variants, colors, fonts, radius, 8 styles), NL commands, desktop/tablet/phone preview (`srcDoc` iframe, `sandbox="allow-scripts"`), versions, undo and rollback |
| `apps/web/src/demo/frame-script.ts` | — | Script injected into the preview (navigation inside the frame, blocked forms) |
| `apps/web/src/demo/store.ts`, `seed.ts` | — | localStorage persistence, 3 synthetic businesses with prebuilt sites |

## 5. Tests that touch the builder

| File | Builder-related coverage |
|---|---|
| `apps/server/test/units.test.ts` | Design-system contrast, proposals validate against the schema, NL edit + apply, unrecognised instruction, render escaping |
| `apps/server/test/commerce_sites.test.ts` | Proposals from Brain, NL edit → immutable version → rollback, unrecognised instruction, publish approval flow, quality gate on stale facts, preview noindex / no orders, website chat, checkout + reservation, overselling, webhook signature/amount/replay, digital delivery tokens, order token, status machine, COD rules, no card columns, emergency stop |
| `apps/web/src/demo/demo.test.ts` | Demo site versions, demoize, live data, commands |
| `tests/e2e/run.mjs`, `tests/e2e/demo.mjs` | Browser E2E: proposals → draft → edit → publish (full stack); demo builder flow |

## 6. Architecture diagram

```mermaid
flowchart LR
  subgraph Inputs
    BB[(Business Brain<br/>brain_facts, confirmed)]
    CAT[(products / inventory<br/>shipping_rates)]
  end
  subgraph Engine["Pure engine (apps/server/src/modules/sites)"]
    SNAP[brain/snapshot.ts<br/>BrainSnapshot]
    DES[design.ts<br/>8 DIRECTIONS · contrast · SVG art]
    GEN[generator.ts<br/>3 fixed layouts × siteType]
    SCH[schema.ts<br/>SiteDoc v1 zod]
    ED[editor.ts<br/>regex NL → PatchOp]
    REN[render.ts<br/>HTML string + inline CSS]
  end
  subgraph Server["apps/server"]
    API[sites.ts<br/>routes + gateway executors]
    GW[policy/gateway.ts<br/>requestAction · approvals · audit]
    Q[quality.ts<br/>publish gate]
    DB[(sites · site_versions immutable<br/>site_proposals · deployments)]
    HOST[host.ts :4100<br/>/s/slug · /p/token]
    COM[commerce.ts<br/>cart · orders · pay-sim · downloads]
    SJS[public/site.js<br/>cart/chat client]
  end
  subgraph UI
    WEB[apps/web pages/Website.tsx]
    DEMO[apps/web demo/site.ts + Builder.tsx<br/>runs engine in browser]
  end
  BB --> SNAP --> GEN
  DES --> GEN --> SCH
  WEB -- proposals / edit / rollback / publish --> API
  API --> GEN
  API --> ED --> SCH
  API --> GW --> DB
  API --> Q
  Q --> DB
  API --> REN
  HOST --> REN
  HOST --> COM --> CAT
  CAT --> REN
  REN --> SJS
  SJS -- quote / checkout / chat --> HOST
  DEMO --> GEN & ED & REN
```

### Edit request sequence (full stack)

```mermaid
sequenceDiagram
  participant O as Owner (Website.tsx)
  participant A as sites.ts /edit
  participant E as editor.parseInstruction
  participant G as gateway.requestAction
  participant X as executor site.patch
  participant D as Postgres
  O->>A: POST {instruction, pageId, dryRun}
  A->>D: draftOf(siteId)
  A->>E: parse(doc, text)
  E-->>A: {ops, explanation, unrecognized}
  alt no ops or dryRun
    A-->>O: explanation / "Nisam prepoznao…"
  else ops
    A->>G: site.patch (actor = website_builder agent)
    G->>X: execute (policy permitting)
    X->>X: applyOps → siteDocSchema re-validate
    X->>D: INSERT site_versions (new number) + qualityCheck
    X->>D: UPDATE sites.draft_version_id
    A-->>O: outcome + explanation
    O->>O: iframe nonce++ → full re-render via /render
  end
```
