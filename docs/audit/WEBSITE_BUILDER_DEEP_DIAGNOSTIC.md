# Website Builder — deep technical and product-quality diagnostic

**Scope:** investigation only. No builder code was changed in this task.
**Date:** 2026-12-04. Branch `claude/nice-cray-fodtt3`, based on `main` 901e370.
**File map and diagrams:** [`WEBSITE_BUILDER_FILE_MAP.md`](./WEBSITE_BUILDER_FILE_MAP.md).
**Screenshots:** [`builder-screens/`](./builder-screens/). They show three synthetic seeded sites rendered by the local host on `:4100`.

**Evidence labels used throughout:**

| Label | Meaning |
|---|---|
| **[code]** | Read in the source |
| **[run]** | Executed in this session |
| **[test]** | Covered by an existing automated test that passed in this session |
| **NOT VERIFIED** | Not checked |

---

## 1. Executive summary

The Website Builder is a **deterministic, template-driven site generator with a rule-based Serbian command parser**. It is not AI. No language model is called anywhere in the pipeline **[code]**. Its foundations are sound:

- a strict, validated document model (`SiteDoc`, zod);
- immutable version history with rollback;
- a policy and approval gateway around every mutation;
- WCAG contrast enforcement;
- escaped HTML output;
- tenant-isolated storage;
- a working local commerce flow: cart, stock reservation, simulated card payment with a signed webhook, and tokenised digital downloads.

**Visual and creative output is the main gap:**

- **Design variety:** 8 hardcoded "directions", 3 fixed section orders per site family, and 12 section types with 1–4 variants each.
- **Repetition:** two businesses in the same industry get **identical** structure, palette and fonts. Only the copy taken from their data differs **[run]**.
- **Imagery:** there are no real images except owner-uploaded product photos. Hero, about and gallery visuals are decorative generated SVG shapes.
- **Typography:** fonts are system stacks only.
- **Editing:** commands cover about 20 fixed intents. Anything outside them is honestly reported as "not recognised", including:
  - "make it look more luxurious";
  - "add testimonials";
  - "change the about text";
  - "add a blog page";
  - any English command **[run]**.

**Can the current architecture reach a Lovable/Shopify/Foundable-class target?**

- **Partially, and only with major reconstruction of the generation and editing layers.**
- **Worth keeping:**
  - the document model, versioning, policy gateway, quality gate, commerce backend and host;
  - the honest truth-model, where every site fact is traceable to a confirmed Business Brain fact.
- **Should be replaced:**
  - the generator (fixed orders + fixed copy);
  - the renderer (one 165-line string template with inline CSS);
  - the editor (regex).
- **Prerequisite for real AI:** a language model runtime and component library. Neither exists in the repository today.

---

## 2. Current architecture

```mermaid
flowchart TD
  Brain[(Business Brain: confirmed facts)] --> Snap[BrainSnapshot]
  Snap --> Gen[generator.ts: pick 3 DIRECTIONS → 3 SiteDoc proposals]
  Gen --> Prop[(site_proposals)]
  Prop -->|owner picks| Draft[site.draft.create → site_versions v1]
  Draft --> Edit[editor.ts regex → PatchOp[] → applyOps → zod]
  Edit --> Ver[(site_versions v2..n, immutable)]
  Ver --> QA[quality.ts gate]
  QA -->|no errors| Pub[site.publish → deployments local_simulated]
  Ver --> Render[render.ts → HTML string]
  Pub --> Host[host.ts :4100 /s/slug]
  Host --> Render
  Host --> Commerce[commerce.ts: cart, orders, pay-sim, downloads]
```

How the parts communicate **[code]**:

- **Generation is a pure function:** `BrainSnapshot → SiteDoc`.
- **Mutations go through the gateway.** Every one of them (`site.draft.create`, `site.patch`, `site.rollback`, `site.publish`) passes through `requestAction` in `policy/gateway.ts`:
  - policy checks run, and agents may need owner approval, e.g. agent-initiated publish;
  - the action is audited.
- **Versions are stored, never edited.** Every change writes a **new** `site_versions` row, and a DB trigger forbids UPDATE on that table. `sites.draft_version_id` and `published_version_id` are pointers.
- **Rendering happens on request, in two places:**
  - the owner API `/render` (sandboxed CSP, `mode: 'proposal'`);
  - the separate host app `:4100`, using `/s/:slug` (published) and `/p/:token` (draft preview).
  - Each render reloads the brain snapshot and products from the database.
- **The static demo** imports the same engine files into the browser through `apps/web/src/demo/site.ts`. It keeps state in `localStorage` and has no commerce.

---

## 3. File and component map

The complete table is in [`WEBSITE_BUILDER_FILE_MAP.md`](./WEBSITE_BUILDER_FILE_MAP.md). Summary:

| Layer | Files |
|---|---|
| Model | `apps/server/src/modules/sites/schema.ts` |
| Design | `apps/server/src/modules/sites/design.ts` |
| Generation | `apps/server/src/modules/sites/generator.ts` |
| Rendering | `apps/server/src/modules/sites/render.ts`, `apps/server/public/site.js` |
| Editing | `apps/server/src/modules/sites/editor.ts` |
| Quality | `apps/server/src/modules/sites/quality.ts` |
| API and executors | `apps/server/src/modules/sites/sites.ts` |
| Hosting simulator | `apps/server/src/modules/sites/host.ts` |
| Commerce | `apps/server/src/modules/commerce/commerce.ts` |
| Owner UI | `apps/web/src/pages/Website.tsx` |
| Demo | `apps/web/src/demo/site.ts`, `apps/web/src/demo/pages/Builder.tsx` |

---

## 4. Generation analysis

| Question | Finding |
|---|---|
| Real generation or templates? | **Templates with parameter substitution.** `generateSite` assembles a fixed set of section objects and picks one of **3 hardcoded orderings** (`generator.ts:57-59`) by `variantIndex` (0, 1, 2) **[code]** |
| How many design systems? | **One** design system (CSS custom properties) with **8 presets** (`DIRECTIONS` in `design.ts`): elegantno, moderno, toplo, sveže, minimalističko, razigrano, profesionalno, tamno. Each preset fixes palette, font pair, radius, density, art style, hero variant and services variant **[code]** |
| Hardcoding | Industry copy is fixed for 8 industries (`INDUSTRY_COPY`) **[code]**: e.g. beauty → "Nega i lepota", "Zakažite termin". Other industries get a generic fallback. Section headings are fixed strings ("Zašto kod nas", "Atmosfera", "Kontakt", "Tu smo za sva pitanja."). Page set and slugs are fixed (`usluge`/`prodavnica`, `kontakt`, `uslovi`) |
| Business info → content | Direct field mapping **[code]**:<br>• `tagline` → hero heading, falling back to industry copy + city;<br>• `description` → hero subheading **and** the about body (duplicated);<br>• services → services items;<br>• FAQ → faq section;<br>• hours → hours table;<br>• address, phone and email → contact card and JSON-LD.<br>"Values" items are generated only from configuration-true statements (`valuesItems`), so the generator never invents claims. That is a real strength |
| Layouts | 3 home-page orders per family (service vs. store). Inner pages always use the same 2-section structure **[run]** |
| Sections | 12 types; variants per type: hero 4, services 3, products 3; about, values, hours, contact, faq, cta and gallery 2 each; policies and inquiry 1 **[code]**. The renderer ignores the `hours` variant (`compact` renders the same table). **Missing types:** testimonials/reviews, team, pricing plans, booking calendar, map, video, blog, newsletter, logo strip, stats, before/after, comparison |
| Images | **No real images** except product photos the owner uploads to the media library. Hero, about, gallery and product placeholders are `artSvg`: abstract generated waves, rings, blobs, grids or stripes in theme colors. The gallery labels them "Dekorativne ilustracije" **[code][run]** (see screenshots) |
| Typography | `FONT_STACKS` are system stacks only (serif/sans/rounded/mono-like). No web fonts, so rendering depends on the visitor's OS **[code]**. In the test container the serif rendered as DejaVu Serif **[run]** |
| Colors | Each preset has a base palette. A brand colour, if present, replaces `primary` and is contrast-corrected by `ensureContrast` **[code]**. **Bug [run]:** changing the style direction discards the brand colour, e.g. `#0a7d4f` → `#2952e3`, because `editor.ts:122` calls `buildTheme(dir, undefined)` unconditionally |
| Spacing | 3 density levels (`compact` 40px, `normal` 64px, `airy` 96px section padding) and one container width of 1120px **[code]** |
| Mobile | A single breakpoint at 760px collapses split grids. Nav becomes a horizontally scrollable row. No horizontal page overflow on 3 sites at 390px **[run]**. The fixed chat/voice widget overlaps content while scrolling on phones **[run]** (`salon-lavanda-mobile.png`) |
| Repetitiveness | **High.** Two beauty businesses with different names produce the same 3 directions (elegantno/sveže/tamno), the same section orders, colors and fonts **[run]**. Every store (food, digital courses) gets "elegantno" or "moderno" first, then "tamno" as the contrast option **[run]** |
| Industries | 8 industries have dedicated copy and direction fits **[code]**. Anything else (e.g. `food`) falls back to generic copy and the default ranking **[run]** |
| Different visual direction requested | Possible only by switching to another of the 8 presets: "promeni stil u moderno", "tamna tema". Free-form direction requests ("luksuznije", "više kao Apple", "minimalistički ali topao") are **not recognised** **[run]** |

Measured cost **[run]**: 200 proposal generations take about 12 ms and 200 page renders about 12 ms (pure CPU, excluding DB). A home page is about 10 KB of HTML with zero `<img>` tags.

---

## 5. The three site categories

### 5.1 Service sites (example: `salon-lavanda`)

| Area | Works | Incomplete / simulated / missing |
|---|---|---|
| Homepage | Hero, services with prices, values, hours, FAQ, CTA, contact **[run]** | Generic look; abstract SVG instead of photos |
| Services | Dedicated `/usluge` page, list/cards/table variants, "cena na upit" for missing price **[code]** | No categories, no durations in table variant headers, no per-service pages |
| About | `about` section from `description` | Same text as hero subheading (duplicated); no team, no story structure |
| Contact | Address, phone (`tel:`), email (`mailto:`), hours **[run]** | No map, no social links |
| Booking / inquiry | Inquiry form → `inquiry.create` through the gateway, rate-limited, consent checkbox **[code][test]** | **No real booking**: no calendar, no slots, no confirmation. CTA "Zakažite termin" leads to an inquiry form |
| Testimonials | — | **Missing** (no section type) |
| Gallery | `gallery` section exists | Only decorative SVG; cannot place uploaded photos in a gallery (props have no image list) |
| Navigation | Sticky header, `aria-current`, skip link **[code]** | No hamburger on mobile, just a scrollable row |
| Mobile | Single column, no overflow **[run]** | Floating chat/voice buttons cover content |
| Visual quality | Clean, readable, accessible contrast | Template-like; see score in §8 |

### 5.2 Physical stores (example: `basta-i-dom`)

| Area | Works | Incomplete / simulated / missing |
|---|---|---|
| Catalog | `/prodavnica` grid of active products (up to 48), out-of-stock shown and button disabled **[run]** | No pagination beyond 48, no sorting, no search |
| Product cards | Name, short description, price, add-to-cart, uploaded image if present **[code]** | Without upload, decorative SVG; `list` variant renders **both** a list and a full grid (duplicate output, `render.ts:164`) **[code]** |
| Product detail pages | — | **Missing.** No route or template; products cannot be linked or shared individually |
| Categories / filters | `categoryId` prop exists on the products section **[code]** | No filter UI, no category pages, and the NL editor cannot set it |
| Cart | `localStorage` cart, server-side re-pricing via `/api/quote`, quantity edit **[run][code]** | No mini-cart, no persistent cart across devices |
| Checkout | Name, email, phone, address, shipping rate choice, terms acceptance, marketing consent **[code][test]** | Single page; no guest account, coupons or tax handling |
| Inventory | Reservation on order with an atomic conditional UPDATE; overselling impossible **[test]** | Reservation release on abandoned card payments: NOT VERIFIED |
| Shipping | Rates (flat, threshold, per-kg, pickup) from `shipping_rates`; address required unless pickup **[code]** | No carrier integration, no zone selection by address |
| Payment | **Simulated.** `card_sim` redirects to the local `/pay-sim` page; HMAC-signed webhook; wrong amount flagged; replay no-op **[test]**. Cash on delivery supported for physical goods | No real provider; clearly labelled "simulacija" in UI and order page **[code]** |
| Mobile | Grid collapses; no overflow **[run]** | Long page (5,583px at 390px) |

### 5.3 Digital stores (example: `ucionica-plus`)

| Area | Works | Incomplete / simulated / missing |
|---|---|---|
| Presentation | "Digitalni proizvodi" grid with "Digitalno" badge **[run]** | Same template as a physical store; no course or curriculum structure, no previews |
| Detail pages | — | **Missing** (same as physical) |
| Purchase | Same cart and checkout; cash on delivery is rejected for digital goods **[test]** | Card payment is simulated |
| Delivery | After payment: order page lists download links. Token = id + HMAC; only a hash is stored; 72 h expiry; `max_downloads`; requires paid status **[code][test]** | **The "file" is the `products.digital_content` text column, served as a `.txt` attachment** (`host.ts:163`). No real file upload, no licence keys, no streaming/course access |
| Download protection | Tokenised, rate-limited, expiry, count limit, tenant check **[test]** | No per-customer watermarking; token in URL (shareable until limits hit) |
| Customer experience | Order page shows status and links; the access token is needed to view it **[test]** | No email delivery (no mail provider); the customer must keep the link |
| Mobile | No overflow **[run]** | — |

---

## 6. Conversational editing

**Mechanism [code]:**

1. `parseInstruction` splits the text on `.`, `;`, newlines and "i + verb".
2. It normalises diacritics.
3. Each part is tested against an ordered chain of regexes; the **first** matching rule wins.
4. Recognised intents:
   - colour (16 named colours or `#hex`), dark/light theme, one of the 8 directions;
   - serif/sans font, bigger/smaller text, rounder/sharper corners, airy/compact density;
   - hero subheading, section heading, SEO title/description, hero button text;
   - add/remove/move a section by type, cycle a section's variant;
   - chat/voice on/off.
5. The output is `PatchOp[]` plus Serbian explanations plus a list of unrecognised fragments.

**Application [code]:**

- `applyOps` clones the document, applies the ops and re-validates the **whole** document with the zod schema. An invalid result throws and nothing is saved.
- A successful edit creates a new immutable version, so **unrelated parts cannot be silently corrupted**.
- Rollback creates a new version with the old content, so history is never rewritten **[test]**.
- `dryRun` gives a preview of the explanation without applying anything.
- The UI preview reloads the iframe after each change. It is a full re-render, not a live patch.

**Probe results [run]** (synthetic beauty site, `exp.ts` in the session scratchpad):

| Instruction | Result |
|---|---|
| `promeni boju u tamnoplavu` | ⚠️ applied **plava** `#1f5fbf`, not dark blue. The `plav` key is matched before `tamnoplav` |
| `promeni boju dugmeta u crvenu` | changes the **global** primary colour, not only the button |
| `neka sajt izgleda luksuznije` | ❌ not recognised |
| `make it more modern` | ❌ not recognised (no English) |
| `dodaj sliku proizvoda` | ⚠️ adds a **decorative gallery** section (the "slik" keyword maps to gallery) |
| `promeni tekst o nama u "…"` | ❌ not recognised (body text of about cannot be edited by command) |
| `promeni naslov u "Novi naslov"` | ✅ hero heading |
| `promeni naslov usluga u "Cenovnik"` | ✅ services heading |
| `dodaj sekciju recenzije` / `dodaj testimonijale` | ❌ not recognised (no section type) |
| `stavi galeriju iznad usluga` | ❌ not recognised (relative positioning unsupported; only up/down/start/end) |
| `ukloni radno vreme` | ✅ |
| `pomeri kontakt na pocetak` | ✅ (moved to index 1; hero stays first) |
| `promeni boju pozadine u crnu` | ✅ bg `#111111`, but text colours are not re-derived; `normalizeTheme` corrects contrast only where its rules apply |
| `promeni stil u moderno` (brand colour set) | ⚠️ brand colour lost (bug, §4) |
| `dodaj stranicu blog`, `prevedi sajt na engleski`, `neka hero bude na celu sirinu` | ❌ not recognised |
| `tamna tema`, `promeni boju u #ff00ff` | ✅ (magenta auto-darkened to `#f200f2` for contrast) |

**Code example, the targeting limits.** `findSection` returns the **first** section of a type on the page (`editor.ts:28-31`). With two CTA sections, the second can never be targeted. Section prop edits only cover `heading`, `subheading` and `ctaLabel`. Item lists, the about body, CTA targets, images and product limits are not reachable by command:

```ts
// editor.ts:28 — always the first match
const s = p.sections.find((x) => x.type === type);
```

**Code example, the brand-colour loss:**

```ts
// editor.ts:122 — both branches pass undefined, brand colour is dropped
d.theme = buildTheme(dir, d.theme.direction === o.direction ? undefined : undefined);
```

**Summary of editing properties:**

| Property | Status |
|---|---|
| Context | The parser sees only the current document and page id, with no conversation memory |
| Major design changes | Limited to switching among the 8 presets |
| Explanations | Every applied op gets a Serbian sentence. Unrecognised text is listed, never guessed. That is honest |
| Undo, versions and rollback | Full history and rollback **[test]**. The demo also has undo |

---

## 7. AI vs deterministic vs templates vs simulated

| Component | Classification | Evidence |
|---|---|---|
| Proposal generation | **Deterministic template** | `generator.ts`; no model call |
| "Recommended" proposal + rationale | **Deterministic ranking** (`fits` list) with **template sentence** | `generator.ts:73-80` |
| Visuals | **Deterministic procedural SVG** (seeded LCG) | `design.ts artSvg` |
| NL editing | **Rule-based regex parser** | `editor.ts` header comment: "Deterministic rule parser (no language model available locally)" |
| Business Brain usage | **Real**: confirmed facts are the only content source, and fact ids are tracked so the quality gate blocks publish when a fact is no longer confirmed **[test]** | `quality.ts:163-170` |
| Website chat | **Deterministic responder** over confirmed facts. The widget itself says "Nije jezički model." | `render.ts:221`, `ai/responder.ts` |
| AI manager "create site" | **Rule-based intent** (regex for digital/shop/service) | `ai/manager.ts:94` |
| Publishing | **Simulated**: renders to the local host; `deployments.target = 'local_simulated'` | `sites.ts:125` |
| Card payment | **Simulated** provider with a real signature check | `commerce.ts:250-316` |
| Digital delivery | **Real token logic**, **text-only content** | `host.ts:150-164` |
| Voice on site | WebRTC to the local voice service. No STT model installed (see earlier audits) | NOT VERIFIED here |
| Any LLM | **None is called.** An Ollama endpoint is configurable, but no model is installed and the builder does not use it | `config.ts`; grep shows no builder call sites |

---

## 8. Scorecard (1–10, with evidence)

| # | Category | Score | Evidence |
|---|---|---:|---|
| 1 | Visual quality | **4** | Clean and readable, but generic. Abstract SVG instead of imagery; values badge renders as a full-width bar (flex column stretch, visible in `basta-i-dom-desktop.png`); about section pairs one sentence with a large illustration **[run]** |
| 2 | Design variety | **3** | 8 presets × 3 orders; same-industry businesses get identical output **[run]** |
| 3 | Layout flexibility | **3** | Fixed page set, 12 section types, 1–4 variants, one container width, no columns or custom blocks **[code]** |
| 4 | Component quality | **4** | Semantic HTML, focus styles, 44px targets; no product detail, testimonials, booking, map, or real gallery **[code]** |
| 5 | Content quality | **3** | Truthful but thin: fixed headings, duplicated description, no generated copy **[run]** |
| 6 | Business-context understanding | **5** | Uses confirmed facts, brand colour, industry fit, configuration-true value claims **[code][test]**; no audience/tone adaptation despite `brand.tone`/`audience` in the snapshot |
| 7 | Conversational editing | **3** | About 20 Serbian intents; of 20 probes, 9 were unrecognised and 3 were applied incorrectly **[run]** |
| 8 | Responsive design | **6** | No overflow at 390px on 3 sites **[run]**; one breakpoint; floating widget overlap; no tablet tuning |
| 9 | E-commerce | **4** | Correct reservation, signed webhook and download tokens **[test]**; no detail pages, filters, real payments, email, or real files |
| 10 | SEO | **6** | Title, description, OG, canonical (published), JSON-LD LocalBusiness/Store, sitemap, robots, noindex for previews **[code]**; no per-product URLs, no OG image, no structured Product data |
| 11 | Accessibility | **6** | WCAG contrast enforced and gated, skip link, `aria-current`, labelled forms, reduced motion **[code][test]**; no automated axe/Lighthouse run: **full audit NOT VERIFIED** |
| 12 | Preview | **6** | Sandboxed preview, device widths, draft token links with noindex **[code][test]**; full reload per edit, no click-to-select |
| 13 | Versioning / rollback | **7** | Immutable versions (DB trigger), rollback as a new version, audit trail **[test]**; no visual diff or branch/compare |
| 14 | Reliability / error handling | **6** | Zod re-validation, gateway outcomes, errors mapped to user messages, rate limits **[code][test]**; known bugs in §9 |
| 15 | Overall UX | **4** | Coherent flow (proposals → draft → edit → publish); creative ceiling is low; editing by command is brittle |

**Comparison to Lovable, Shopify and Foundable** is based on general product knowledge. Those products were **not inspected or tested** in this task, so the comparison is **NOT VERIFIED** against current versions:

| Product | Typical capabilities | Main gaps here |
|---|---|---|
| Lovable | LLM code generation with open-ended layouts and real assets | §6 (editing) and §4 (generation) |
| Shopify | Mature commerce: product pages, variants, collections, payments, themes ecosystem | §5.2 and §5.3 |
| Foundable | Brand-centred, polished presentation | Visual quality and imagery |

---

## 9. Performance and technical debt

**Rendering and latency**

- **Every page request** to the host runs `brainSnapshot(db)` (several queries) plus `loadProducts(db)` and renders from scratch, with no HTML cache **[code]** (`sites.ts:28-33`, `host.ts:65`).
- Fine at MVP scale. At any traffic level, published versions should be rendered once and cached, because they are immutable.

**DB queries**

- `GET /sites/:id` runs `qualityCheck` on every load: 2–5 extra queries **[code]**.
- `newVersion` also runs `qualityCheck` on every patch.

**Re-renders and preview**

- The owner preview reloads the whole iframe after each edit (`nonce`).
- The demo rebuilds `srcDoc` HTML via `useMemo`.
- Re-render profiling: **NOT VERIFIED**.

**Validation**

- Strong. Strict zod on the document and on `.strict()` props; ops re-validated after apply.
- `/patch` accepts arbitrary op objects (`z.record`), but the result is schema-checked **[code]**.

**Consistency**

- The server and demo share the engine. The demo diverges through `demoize`: tokens, no cart, extra FAQ and policies.
- Changes to the engine must be checked in both places.

**Known bugs found [run/code]:**

1. Direction change drops the brand colour (`editor.ts:122`).
2. Colour word order: `plav` matches before `tamnoplav`. The same risk exists for other compound words (`editor.ts:21,44`).
3. `products` `list` variant renders the list **and** the full grid (`render.ts:164`).
4. `.badge` in values cards stretches to full width (flex column without `align-self`), a visual defect (`render.ts:114,172`).
5. "slik" (image) maps to the decorative gallery, which misleads owners who want real photos (`editor.ts:23`).
6. `findSection` can target only the first section of a type (`editor.ts:28`).
7. `description` is reused as both hero subheading and about body (`generator.ts:40,52`).
8. Section ids use a module-level counter plus `Math.random` (`generator.ts:18-19`): not deterministic for tests, harmless in practice.
9. In `generateSite`, `altVar` ignores its `t` argument; the variant index only cycles fixed lists **[code]**.

**Scalability**

- Rate limits are in-process (`rateLimit` map), so they don't hold across multiple instances.
- Media are stored on the local disk (`config.storageDir`). Both are single-node assumptions.

**Test coverage**

- 40 builder/commerce tests pass **[run]**.
- No tests for:
  - render snapshots per variant;
  - mobile layout;
  - every NL intent (most probes in §6 are untested);
  - brand-colour persistence;
  - the `list` variant;
  - axe accessibility.

---

## 10. Security observations

This is code reading only, not a penetration test.

**Positive [code][test]:**

- **Output encoding:** all user and business text passes through `escapeHtml` in `render.ts`. JSON-LD escapes `<`. `site.js` escapes server-provided names (`esc`).
- **CSP:**
  - The owner preview uses `default-src 'none'; sandbox`.
  - Hosted sites use a strict CSP: `script-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors` limited.
- **Tenant isolation:** every query runs inside `withTenant` (Postgres RLS). Public host lookups go through `SECURITY DEFINER` functions (`sys_site_by_slug`, `sys_delivery_by_token`) and then switch to the tenant. The download route additionally checks `found.business_id === r.businessId`.
- **Tokens:** the order access token and the delivery token are HMAC-derived. The database stores only the delivery token's hash **[test]**.
- **Payment simulator:** the webhook is HMAC-signed with a 300 s window. Amount and replay are checked **[test]**. No card data columns exist **[test]**.
- **Media uploads:** magic-byte checks allow only PNG, JPEG and WebP, with a 5 MB limit. Files are stored with mode 0600.
- **Previews:** `noindex` (header + meta + robots.txt). Previews refuse orders **[test]**.
- **Agent safety:** agent-initiated publishing requires owner approval **[test]**. Emergency stop blocks orders **[test]**.

**Observations / risks:**

- Delivery and order links carry the token in the URL. `referrer-policy: no-referrer` is set on the order page, but URLs can still leak through sharing or history. Usual for this pattern; acceptable with expiry and download limits.
- `/api/b/:businessId/sites/:id/patch` lets the owner send raw ops. Safe due to schema validation, but there is no allow-list of `setSectionProp.prop` beyond the strict props schema.
- Rate limits are in memory: they reset on restart and are per-instance.
- The digital content is a DB text column. It is fine for keys or links, but large files would bloat the DB.
- Third-party fonts and images are not used, so there are no external requests from generated sites. That is privacy-positive.

---

## 11. Testing results (this session)

| Command | Result |
|---|---|
| `vitest run test/units.test.ts test/commerce_sites.test.ts` (apps/server) | **40/40 passed** [run] |
| `pnpm test` (apps/server, all) | 110/110 passed (Phase 1 verification) [run] |
| `pnpm test:demo` | 19/19 passed [run] |
| `tests/e2e/run.mjs` (full stack, includes builder flow) | 18/18 passed (Phase 1 verification) [run] |
| `tests/e2e/demo.mjs` (includes demo builder) | 18/18 passed [run] |
| Synthetic generator/editor probes (`exp.ts`, scratchpad, not committed) | Results in §4 and §6 [run] |
| Playwright screenshots of 3 seeded synthetic sites, desktop 1280 + mobile 390, plus cart page | 10 PNGs in `docs/audit/builder-screens/`; **0 console errors; no horizontal overflow** [run] |
| Cart flow (add → `/korpa`) on `basta-i-dom` | Line "Sveća lavanda × 1 — 1.200 RSD" shown [run] |

**Missing tests (recommended):**

- Render snapshot per section variant.
- NL intent table tests (each regex intent + negative cases, colour compound words).
- Brand-colour persistence across `setDirection`.
- Product `list` variant output.
- axe-core accessibility on generated pages. This needs a dev dependency: **not added**, per the no-new-dependencies rule.
- Mobile visual regression.
- Digital-delivery expiry by time.
- Abandoned card-sim reservation release.

---

## 12. Critical weaknesses

1. **No real generative capability.** Output variety is bounded by 8 presets × 3 orders × fixed copy.
2. **No imagery pipeline.** Without photos, every site looks abstract and generic.
3. **The editing ceiling is low.** Regex intents cannot express content rewrites, new section types, relative layout or style descriptions.
4. **Commerce is incomplete for real stores:**
   - no product detail pages, categories or filters;
   - no real payment provider;
   - no transactional email;
   - digital goods are text only.
5. **The section library is too small** for service businesses (no testimonials, booking, team, map) and stores (no collections, PDP, reviews).
6. **Known correctness bugs** in editing and rendering (§9).

---

## 13. Reusable components (keep)

| Component | Reason |
|---|---|
| `schema.ts` `SiteDoc` concept | Versioned, strict document model. Extend it, don't replace the idea |
| `site_versions` immutability + rollback + gateway executors (`sites.ts`) | Correct, tested, audited |
| `quality.ts` publish gate | Especially the stale-fact check and the contrast checks |
| `design.ts` contrast utilities (`contrast`, `ensureContrast`, `normalizeTheme`) | Correct and reusable in any renderer |
| Commerce backend (`commerce.ts`): pricing, reservation, state machine, signed webhook interface, delivery tokens | Swap the simulator for a real provider later behind the same interface |
| `host.ts` security envelope (CSP, rate limits, token routes, noindex previews) | Keep |
| Business Brain fact provenance (`factIds`) | A differentiator: truthful sites |
| The policy/approval gateway around agent actions | Keep |

## 14. Components needing refactor

| Component | Refactor |
|---|---|
| `editor.ts` `applyOps` / `PatchOp` | Keep the op model, fix the bugs, add ops (setItems, setImage, addPage, setSectionPropAny with allow-list, target by section id) |
| `sites.ts` `renderSiteHtml` | Cache rendered HTML per (version, page). Snapshot the brain data into the version at publish time |
| `Website.tsx` / demo `Builder.tsx` | Click-to-select sections, inline editing, diff view between versions |
| `demo/site.ts` | Reduce divergence from the server (feature flags instead of rewriting the document) |
| Media library | Allow images in hero, about and gallery props; alt text required (the gate already checks it) |

## 15. Candidates for replacement

| Component | Replace with |
|---|---|
| `generator.ts` (fixed orderings + `INDUSTRY_COPY`) | Constraint-based composer over a much larger section/component library. Later, an LLM planner that proposes a `SiteDoc` validated by the same schema |
| `render.ts` (string template + one inline CSS block) | Componentised renderer (e.g. per-section templates or SSR components) with a real design-token system and web fonts. Self-hosted, free fonts only |
| `editor.ts` `parseInstruction` (regex) | Intent model: an LLM or a local small model producing `PatchOp[]`, keeping the current validation and explanation contract. Keep the regex parser as an offline fallback |
| `artSvg` as the primary visual | Owner photos plus a properly licensed free stock source (owner decision; must respect budget and licences). SVG remains a fallback |

## 16. Recommended future architecture

**Principles to keep:**

- The model (an LLM, when available) only **proposes**.
- Deterministic code **validates, applies, versions, checks quality and publishes**.
- Nothing reaches a site without passing the schema, the quality gate and the gateway.

```mermaid
flowchart LR
  Brain[(Business Brain facts)] --> Planner
  Media[(Media library: owner photos)] --> Planner
  Planner["Site planner<br/>(LLM or rules fallback)"] -->|SiteDoc v2 proposal| Validate[zod schema v2 + quality gate]
  Chat[Owner instruction] --> Intent["Intent → PatchOp v2<br/>(LLM or regex fallback)"] --> Validate
  Validate --> Versions[(immutable versions)]
  Versions --> Renderer["Component renderer<br/>(section library, tokens, fonts)"]
  Renderer --> Cache[(rendered HTML cache per version)]
  Cache --> Host[Host / static export]
  Host --> Commerce["Commerce: PDP, collections, cart,<br/>provider adapter (sim → real)"]
```

## 17. Prioritized reconstruction roadmap

This is a proposal only. Nothing has been started.

| Phase | Work | Rationale |
|---|---|---|
| **R0: fixes and tests** (small) | Fix bugs 1–6 from §9 and add the missing tests from §11 | Cheap, removes visible defects, protects the next phases |
| **R1: imagery + section library** | Images in hero, about and gallery from the media library. Add testimonials, team, map (static), pricing, PDP, collections | The biggest visual quality jump without AI |
| **R2: renderer and design tokens** | Componentised renderer, self-hosted free fonts, richer tokens (type scale, spacing scale, shadows), 2–3 breakpoints, mobile menu, published-HTML cache | Visual quality and performance |
| **R3: composer** | Replace fixed orderings with constraint-based composition by industry and content availability. Larger direction space (palette × type × layout) | Design variety |
| **R4: commerce completion** | Product detail pages, categories/filters/search, transactional email adapter (sim first), digital file storage, payment provider adapter interface | Real store readiness. Real providers need an owner decision on costs |
| **R5: AI layer (optional, needs decision)** | A local or hosted model to propose `SiteDoc` and `PatchOp`, keeping validation. Must respect the budget rule: a local model needs hardware; a hosted model has a cost | Open-ended editing and content |

## 18. Unverified areas and information needed

**Not verified in this task:**

- Lovable/Shopify/Foundable current feature sets (no external inspection).
- Accessibility with an automated checker (axe/Lighthouse not available without new dependencies).
- Voice assistant on sites.
- Abandoned-reservation cleanup.
- Performance under load.
- Re-render profiling of the owner UI.
- Tablet-specific layouts.
- Real-device rendering of system fonts.

**Decisions needed from the owner:**

1. Is an LLM acceptable (local vs. hosted, cost limits)?
2. Source of images: owner uploads only, or a free licensed stock library?
3. Which payment and e-mail providers, and when? Both have costs and contracts.
4. Target languages for sites and editing (Serbian only, or also English)?
5. Priority between service sites and stores for R1–R4.
