# Website Builder — next-generation blueprint

Status: **design only**. Nothing in this document is implemented. Its starting point is the state of branch `claude/nice-cray-fodtt3` after R0 stabilization (see [`../audit/WEBSITE_BUILDER_R0_RESULTS.md`](../audit/WEBSITE_BUILDER_R0_RESULTS.md)). The current code is described in [`../audit/WEBSITE_BUILDER_DEEP_DIAGNOSTIC.md`](../audit/WEBSITE_BUILDER_DEEP_DIAGNOSTIC.md) and [`../audit/WEBSITE_BUILDER_FILE_MAP.md`](../audit/WEBSITE_BUILDER_FILE_MAP.md). The roadmap that turns this into work is [`WEBSITE_BUILDER_IMPLEMENTATION_ROADMAP.md`](./WEBSITE_BUILDER_IMPLEMENTATION_ROADMAP.md).

Constraints this blueprint respects:
- $0 budget: no paid APIs, hosting or models; no data sent to external AI services.
- The site document (`SiteDoc`) stays the single source of truth.
- Every change goes through validation → immutable version → owner approval for publishing.
- Presentation is kept apart from commerce logic.

---

## 1. Proposed architecture

The builder becomes a pipeline of eight layers. Each layer has a typed input and output, so any one of them can be replaced (for example rules → local model) without touching the others.

```mermaid
flowchart TB
  subgraph A["A · Business understanding"]
    BB[(Business Brain<br/>confirmed facts)] --> BP[BusinessProfile]
    CAT[(Catalog · inventory<br/>shipping · policies)] --> BP
  end
  subgraph B["B · Website planning"]
    BP --> SP[SitePlan<br/>pages · goals · sections · data needs]
  end
  subgraph C["C · Design system"]
    BP --> DT[DesignTokens<br/>palette · type · spacing · shape · motion]
  end
  subgraph D["D · Page composition"]
    SP --> CMP[Composer]
    DT --> CMP
    LIB[Component registry<br/>blocks + variants + slot schemas] --> CMP
    CMP --> DOC[SiteDoc v2]
  end
  subgraph E["E · Rendering"]
    DOC --> R[Renderer<br/>HTML + scoped CSS + islands]
    COMM[Commerce services<br/>cart · checkout · delivery] -. data via API, never in SiteDoc .-> R
  end
  subgraph F["F · Conversational editing"]
    U[Owner instruction] --> INT[Intent resolver<br/>rules → optional local model]
    INT --> OPS[PatchOp plan + outcomes]
  end
  subgraph G["G · Validation / QA"]
    OPS --> V[Schema · structural · a11y · SEO ·<br/>content truth · commerce checks]
    DOC --> V
  end
  subgraph H["H · Versioning / approval"]
    V --> VER[(Immutable site_versions)]
    VER --> APP[Gateway approval → publish]
  end
  OPS --> DOC
```

The main differences from today:

| Today | Proposed |
|---|---|
| `generator.ts` maps the Brain straight to a `SiteDoc` with 3 fixed orderings | Layers A, B, C and D are separate steps with their own artifacts (`BusinessProfile`, `SitePlan`, `DesignTokens`) |
| 12 section types, each with hard-coded variants inside one 165-line `render.ts` | A component registry. Each block has a slot schema, variants, its own CSS module and its own tests |
| Theme = a few colours, 2 font choices, radius, scale, density | Token system: a colour ramp, a type scale, spacing and shape tokens, all derived and contrast-checked |
| Parser output = ops | Parser output = an **edit plan** of ops plus per-clause outcomes (already introduced in R0) |
| Quality gate at publish time only | Validation runs after every generation and every edit; publish runs the same checks plus approval |

---

## 2. Layer responsibilities

For each layer: what it does, what goes in and out, what existing code is reused or refactored, which modules are new, and how it talks to the other layers.

### A. Business understanding

- **Responsibility:** turn confirmed Business Brain facts and catalog data into one normalized, typed `BusinessProfile`. It does not invent facts. Anything missing is marked as missing, not filled with placeholder text.
- **Input:** `BrainSnapshot` (`apps/server/src/modules/brain/snapshot.ts`), products, inventory, shipping rates, policies.
- **Output:** `BusinessProfile { category: service | physical_store | digital_store, industry, offer[], audience?, tone?, locations[], contact, trustSignals[], gaps[] }`. Each field records its source fact id, so the content-truth check in layer G can trace it back.
- **Reuse:** `brain/snapshot.ts` as is. The confirmed-facts rule already in `quality.ts` (stale-fact warning).
- **Refactor:** `generator.ts` `INDUSTRY_COPY` becomes fallback copy used *only* when the profile has a gap, and labelled as a suggestion.
- **New:** `sites/profile.ts` (pure function plus tests).
- **Communication:** a pure function, called by B and C. No database access inside the function; the caller loads the data.

### B. Website planning

- **Responsibility:** decide which pages exist, what each page is for (goal: book, buy, inquire, download, trust) and which section *intents* each page needs, for example "proof", "offer", "primary action", "FAQ". It does not decide visuals.
- **Input:** `BusinessProfile`, chosen category, optional owner constraints ("one page only", "no prices").
- **Output:** `SitePlan { pages: [{ id, slug, goal, intents: SectionIntent[], dataNeeds[] }] }`.
- **Reuse:** the page lists in `generator.ts` (usluge/prodavnica, kontakt, uslovi) become the first plan templates.
- **New:** `sites/planner.ts` with one plan template per category (section 4) and rules that drop intents that have no data. For example, no testimonials intent without real reviews.
- **Communication:** called once per generation. The plan is stored with the proposal, so it can be explained to the owner ("I added a FAQ page because you have 6 confirmed answers").

### C. Design system

- **Responsibility:** produce a complete, accessible token set from a *direction* plus brand inputs.
- **Input:** direction key, optional brand colour and accent (persisted since R0 as `theme.brandColor` and `theme.accentColor`), the category's density preference.
- **Output:** `DesignTokens`:
  - `color`: a ramp of 50–900 for primary and neutral, plus semantic tokens (surface, text, muted, border, success, warning, danger), all contrast-checked;
  - `type`: a modular scale and font roles;
  - `space`: a 4- or 8-based scale;
  - `shape`: radius and border scale;
  - `elevation`;
  - `motion`: durations, plus `reduced` for `prefers-reduced-motion`.
- **Reuse:** `design.ts` `contrast` / `ensureContrast` (correct and tested), `DIRECTIONS` as seeds, `artSvg` (deterministic decorative art), `inferBrandColor` (R0).
- **Refactor:** `buildTheme` → `buildTokens`. The current `theme` object in `SiteDoc` is derived from tokens, so old documents keep rendering (see the migration in section 3).
- **New:** `sites/tokens.ts` with colour-ramp generation in OKLCH, done in pure TypeScript with no dependency.
- **Communication:** a pure function. The tokens are serialized as CSS custom properties by the renderer (E).

### D. Page composition

- **Responsibility:** fill each page's intents with concrete components and variants from the registry, and fill each component's slots with content from the profile. Variety comes from here, controlled by the rules in section 5.
- **Input:** `SitePlan`, `DesignTokens`, `BusinessProfile`, component registry, a seed.
- **Output:** a `SiteDoc` (v2: each section carries `component`, `variant`, `slots` and `tokensOverride?`).
- **Reuse:** `schema.ts` zod approach (closed, strict schemas). `SECTION_TYPES` become the first registry entries.
- **New:**
  - `sites/components/<name>/` — one folder per component holding `schema.ts` (slot zod schema), `render.ts`, `style.css.ts`, `variants.ts` and `*.test.ts`;
  - `sites/registry.ts`;
  - `sites/composer.ts`.
- **Communication:** the composer only produces documents. It never renders and never writes to the database.

### E. Rendering

- **Responsibility:** turn a `SiteDoc` plus tokens into HTML, CSS and a minimal client script. The output must be identical for the same input (deterministic), so snapshot tests and visual regression tests work.
- **Input:** `SiteDoc`, `DesignTokens`, *read-only* commerce data (products, prices, stock flags) passed in by the caller.
- **Output:** HTML documents per page, one CSS file with only the components used, `site.js` islands (cart, inquiry form, chat).
- **Reuse:**
  - `render.ts` escaping helpers and the JSON-LD, OG and meta logic;
  - the CSP set in `host.ts`;
  - `public/site.js` cart and inquiry client;
  - the R0 product card, product row and badge fixes.
- **Replace:** the single-file `renderSection` switch. Each component renders itself. The inline `<style>` grows only by the components a page actually uses.
- **New:** `sites/render/page.ts`, `sites/render/css.ts` (CSS collector, scoped by component class), `sites/render/islands.ts`.
- **Communication:** called by `sites.ts` (owner preview), `host.ts` (published / draft preview) and the static demo. The renderer must never place orders, compute prices or decide stock. It only displays values that commerce services computed.

### F. Conversational editing

- **Responsibility:** turn an owner instruction (Serbian or English, text or voice transcript) into an *edit plan*, and explain what will happen before anything changes.
- **Input:** instruction, current `SiteDoc`, current page id, context (products, media library), optionally the previous turn for follow-ups ("make it darker" → the same section as before).
- **Output:** `ParseResult` as defined in R0: `ops`, per-clause `outcomes` (ok / noop / ambiguous / unsupported / refused / unrecognized), category, `safe`, owner-facing message.
- **Reuse:** the R0 `editor.ts` model as is:
  - quote masking;
  - current-page targeting;
  - no silent substitution;
  - `applyOps` with zod re-validation;
  - the 114-case command suite as the regression baseline.
- **Refactor:**
  - split `editor.ts` into `intent/lexicon.ts` (colours, section words, verbs in both languages), `intent/rules.ts` and `intent/plan.ts`;
  - operations address components by stable section id, not by type;
  - new op types: `setSlot`, `setComponentVariant`, `setToken`, `attachMedia(role)`. The media roles are `productImage`, `productGallery`, `decorative` and `hero`, the four roles R0 learned to tell apart.
- **New:** an `IntentResolver` interface with two implementations: `RuleResolver` (today) and later an optional `LocalModelResolver` (section 6). Whichever resolver runs, its output goes through the same validator.
- **Communication:** `sites.ts /edit` and `ai/manager.ts` call the resolver, then G, then H.

### G. Validation / QA

- **Responsibility:** decide whether a document or an edit is acceptable, and say why.
- **Input:** `SiteDoc` (before and after), edit plan, profile, commerce data.
- **Output:** `Report { errors[], warnings[], scores{...} }`. Errors block saving the version (for structural problems) or publishing (for quality problems).
- **Checks:**
  - schema (zod);
  - structural: hero first, at most one H1, no empty required slots, section limits;
  - accessibility: contrast across every token pair actually used, alt text for content images, focus styles present, heading order;
  - SEO: title and description length, unique titles, canonical, sitemap;
  - content truth: every phone number, price, address and opening hour traces to a confirmed fact or a catalog row;
  - commerce: prices come from the catalog, the shipping page exists when shipping is enabled, terms exist;
  - performance budget: bytes of CSS and JS, number of images, image dimensions.
- **Reuse:** `quality.ts` (all current checks), `ensureContrast`.
- **New:** `sites/validate/*.ts`, one file per check family, plus a headless-browser QA script for tests and CI only (`tests/e2e`, Playwright, already installed).
- **Communication:** a pure function. Called after F and after D, and again by H before publishing.

### H. Versioning / approval

- **Responsibility:** store every accepted document as an immutable version, allow preview, rollback and diff, and publish only after owner approval through the gateway.
- **Reuse, unchanged:**
  - `site_versions` with its immutability trigger;
  - `policy/gateway.ts` `requestAction`, approvals and audit;
  - `deployments`;
  - preview tokens in `host.ts`.
- **New:** a structured version diff ("changed heading on Usluge; colour #1f5fbf → #1d3d6e"), shown before applying and in the version list.
- **Communication:** the only layer that writes site state to the database.

---

## 3. Data model and data flow

### SiteDoc v2 (proposal)

```ts
SiteDocV2 = {
  version: 2,
  siteType, lang, meta,
  tokens: DesignTokensRef,          // direction + brand/accent + overrides
  pages: [{
    id, slug, title, goal,
    sections: [{
      id,                            // stable id; edits target this, not type
      component: ComponentKey,       // registry key e.g. 'hero.split'
      variant: string,
      slots: Record<string, SlotValue>, // validated by the component's slot schema
      bind?: { products?: ProductQuery } // data binding; product data is never copied in
    }]
  }],
  features: { cart, chat, voice, booking? }
}
```

**Migration:** v1 → v2 is a pure function. Each v1 `section.type` maps to a registry component with the same visual output, and `theme` maps to `tokens` through `inferBrandColor`. Migration runs on read, and v1 versions stay untouched in `site_versions`. A golden test renders every seed site before and after migration and compares the HTML structure.

### Generation data flow

```mermaid
sequenceDiagram
  participant O as Owner
  participant S as sites.ts
  participant A as profile
  participant B as planner
  participant C as tokens
  participant D as composer
  participant G as validate
  participant H as versions/gateway
  O->>S: "make me a website" (+ optional constraints)
  S->>A: BrainSnapshot + catalog
  A-->>S: BusinessProfile (+ gaps)
  S->>B: profile
  B-->>S: SitePlan
  loop 3 directions (distinct by rule)
    S->>C: direction + brand
    C-->>S: DesignTokens
    S->>D: plan + tokens + profile + seed
    D-->>S: SiteDoc v2
    S->>G: validate
    G-->>S: report (proposal discarded/regenerated if errors)
  end
  S-->>O: 3 proposals + why each differs + gaps to fill
  O->>S: choose one
  S->>H: create draft version (immutable)
```

### Editing data flow

```mermaid
sequenceDiagram
  participant O as Owner
  participant F as IntentResolver
  participant P as plan preview
  participant G as validate
  participant H as versions
  O->>F: instruction + page + context
  F-->>P: ParseResult (ops + outcomes + safe)
  alt not safe
    P-->>O: what was understood, what was not, a question or a refusal (no change)
  else safe
    P->>G: applyOps on clone → validate
    alt errors
      G-->>O: explain why it cannot be applied (no change)
    else ok
      P-->>O: diff preview (dry run)
      O->>H: confirm → new immutable version
    end
  end
```

The current dry run plus apply in `Website.tsx` already follows this shape. What is new is the diff preview and the validation step running before the version is stored.

---

## 4. Component architecture

### Component contract

```ts
interface Component<S extends z.ZodTypeAny> {
  key: string;                         // 'products.grid'
  intents: SectionIntent[];            // which plan intents it can fulfil
  categories: SiteType[];              // where it is allowed
  slots: S;                            // zod slot schema
  variants: Record<string, VariantSpec>;
  render(slots: z.infer<S>, ctx: RenderCtx): string; // pure, escaped
  css(tokens: DesignTokens, variant: string): string;
  editableBy: { [slot: string]: 'text' | 'richtext' | 'media:<role>' | 'list' };
  checks?: (slots, ctx) => Issue[];    // component-specific QA
}
```

Rules for every component:
1. **Pure and escaped.** It renders only from its slots and context; no global state.
2. **Accessibility built in.** The heading level is passed in by the page, never hard-coded. Every interactive element is keyboard-reachable. Images require `alt` unless their role is `decorative`.
3. **Responsive without JavaScript.** Layouts use CSS grid and flex with intrinsic sizing. This avoids the R0 badge class of bug, where a flex child is stretched.
4. **Tested.**
   - Slot schema tests.
   - Rendering tests with empty, single and many items: the R0 product-list duplication was caught exactly this way.
   - One Playwright visual check at 390px and 1280px.
5. **Commerce-free.** Product components take already-priced `ProductView` objects. They do not import commerce code.

### Initial registry (mapped from today's 12 section types)

| Intent | Components (variants) | Exists today as |
|---|---|---|
| Hero / primary message | `hero.split`, `hero.centered`, `hero.banner`, `hero.media` | `hero` (3 variants) |
| Offer | `services.cards`, `services.list`, `services.table`, `pricing.tiers` | `services`, part of `pricing` |
| Products | `products.grid`, `products.list`, `products.featured`, `collection.header` | `products` (R0-fixed variants) |
| Trust | `values.badges`, `stats.row`, `testimonials.quotes`*, `logos.strip`* | `values`, `stats` |
| About / team | `about.text`, `about.media`, `team.grid`* | `about` |
| Gallery | `gallery.mosaic`, `gallery.strip` | `gallery` |
| FAQ | `faq.accordion`, `faq.columns` | `faq` |
| Action | `cta.band`, `inquiry.form`, `booking.request`* | `cta`, `contact` |
| Location | `contact.details`, `map.static`* | `contact` |
| Commerce pages | `pdp.main`*, `cart.page`, `checkout.page`, `order.status`, `download.access`* | `renderCheckoutMain`, host routes |

\* = new. These are the sections that R0 now honestly reports as "unsupported": testimonials, team, map, and so on.

---

## 5. Visual quality and variety strategy

The goal is sites that look *designed for this business* and that differ from one another in meaningful ways. Copying any competitor's templates, layouts or visual identity is explicitly out of scope; every layout is built from first principles inside the registry.

1. **Variety is a vector, not a template.** A proposal is a combination of axes:
   - direction (palette family, type pairing);
   - layout rhythm (dense / airy);
   - hero archetype;
   - section order within what the plan allows;
   - shape language (sharp / soft / pill);
   - imagery treatment (photo / art / none).
2. **Proposals must be distinct.** Three proposals must differ on at least three axes. This is enforced by a distance function and tested, which replaces today's "3 fixed orderings".
3. **Rules over randomness.** Each axis value has *fit rules* tied to industry and category. A law office never gets a pill-shaped neon theme, and a bakery can. A seed picks among the values that fit, so the same brief and seed give the same site.
4. **Typography as the main quality lever.** Use a modular type scale, maximum line length (about 65ch), and consistent vertical rhythm from spacing tokens. Fonts stay system and self-hosted only: no third-party font CDNs, which costs nothing and keeps visitors' data private.
5. **Imagery honesty.**
   - Use the owner's own media when it exists.
   - Otherwise use deterministic SVG art (`artSvg`, kept and extended).
   - Never use stock photos that suggest a real place, person or product the business doesn't have.
   - Product images are only ever catalog images.
6. **A design-review checklist in code.**
   - Spacing tokens only, no magic numbers.
   - At most 2 font families and 3 weights.
   - At most one primary action per viewport.
   - Contrast verified for every pair used.
   - These checks run in layer G.
7. **Human review set.** A fixed gallery of generated sites (section 9 briefs × directions) is rendered to screenshots on every change to D or E, so regressions in look are seen and not only measured.

---

## 6. AI strategy

### 6.1 Options compared

| | 1. Deterministic engine (rules, templates, constraint solving) | 2. Licensed open-weight model, run locally (inference only) | 3. Fine-tuning an open-weight model | 4. Training a foundation model from scratch |
|---|---|---|---|---|
| **What it can do** | Exact, explainable edits; guaranteed valid output; Serbian and English lexicons; layout composition under rules | Paraphrase-tolerant intent parsing; drafting copy from confirmed facts; summarizing; suggesting plans | Better accuracy on *our* op format and Serbian business vocabulary; smaller model for the same quality | In principle anything; in practice a model weaker than available open-weight ones unless very well funded |
| **Limits** | Only understands phrasings someone wrote rules for (R0: 114/114 on the suite, but unseen phrasings still fall to "ambiguous" or "unrecognized"); cannot write genuinely new copy | Can hallucinate; output must be constrained to JSON and validated; Serbian quality varies by model; needs a capable machine | Needs a labelled dataset (thousands of instruction → plan pairs), evaluation discipline, and a GPU for training | Needs very large text corpora, thousands of GPU-hours or more, and a research team; legal work on data licensing |
| **Infrastructure** | None beyond the current server | A local inference runtime on the owner's or operator's machine (the repo already detects a local Ollama on `127.0.0.1` only, in `ai/models.ts`); CPU works for small models but slowly, a GPU is better | A GPU for training (rented or owned), storage, and an evaluation harness | Clusters, data pipelines, a training-ops team |
| **Cost** | $0 | $0 in software if the operator already owns the hardware; electricity and hardware otherwise | Not $0: GPU time and dataset work | Far beyond this project's budget |
| **Privacy** | Perfect: no data leaves the process | Good if strictly local (localhost only, as the code already enforces); every model's licence must be checked | Training data must be synthetic or consented; the trained weights could memorize private data if trained on it | Same as fine-tuning, at much larger scale |
| **Fit with Business Brain** | Reads confirmed facts directly | Gets confirmed facts as context; layer G checks every claim against them | Same as option 2 | Same as option 2 |
| **Fit with agents, tools, permissions, validation** | Native: produces `PatchOp`s that go through the gateway | Must be used as a *proposer only*: it outputs an edit plan in the R0 `ParseResult` format, then the same validator, gateway and approval apply. It never gets tools that write directly | Same as option 2 | Same as option 2 |

### 6.2 Recommendation

**Build a proprietary *platform*, not a proprietary foundation model.**

The value of Moj Menadžer is in:
- the Business Brain (confirmed, per-tenant facts);
- the typed `SiteDoc` and component registry;
- the validator;
- the permission gateway;
- versioning and approval.

A language model is a replaceable component inside that loop. Training one from scratch would cost the most and differentiate the least.

Recommended long-term architecture:

```
instruction ─► RuleResolver ──► confident?  ── yes ─► edit plan
                    │ no
                    ▼
          LocalModelResolver (optional, localhost only, JSON-schema constrained)
                    │
                    ▼
            edit plan (same ParseResult type)
                    │
    validator (G) ─► diff preview ─► owner confirms ─► immutable version (H)
```

1. **Now ($0, no new dependencies):** keep the rule resolver as the default and grow it from real failures.
   - Every "unrecognized" and "ambiguous" outcome is logged locally, as text only and without business data.
   - That log becomes both new rules and, later, evaluation data.
2. **Optional, still $0 where hardware exists:** a `LocalModelResolver` behind a feature flag. It is used only when the rules return unrecognized or ambiguous, it runs only against a localhost runtime the operator installed themselves, and it is constrained to the `ParseResult` JSON schema. It is never the only safeguard: invalid output is rejected exactly like a bad rule result. The same model can draft copy from confirmed facts, with every claim checked by the content-truth validator.
3. **With funding:** fine-tune a small open-weight model on a synthetic plus consented dataset of instruction → edit-plan pairs, measured against the command suite and the benchmark in section 9. Only adopt it if it beats rules plus the base model on the "incorrectly applied" metric, which must stay at 0.
4. **Not recommended:** training a foundation model from scratch.

### 6.3 What is free now vs. what needs funding

| Item | Free now | Needs funding |
|---|---|---|
| Rule resolver, lexicons, command suite | ✔ | |
| Component registry, tokens, composer, validator | ✔ (engineering time only) | |
| Local open-weight inference on existing hardware | ✔ (if the hardware exists; licences must be checked) | A dedicated GPU machine for operators who don't have one |
| Hosted inference for many tenants | | ✔ servers and GPUs |
| Fine-tuning | | ✔ GPU time, dataset creation and review |
| Human design review at scale, user testing | | ✔ |
| Real payment providers, real hosting, domains | | ✔ (currently simulated: `pay-sim`, `host.ts`) |

---

## 7. Business category requirements

**Separation rule:** presentation components never compute money, stock or access. They receive `ProductView` / `OrderView` / `DownloadView` objects from commerce services. Commerce services never emit HTML. Today `commerce.ts` and `host.ts` mostly respect this already; the new registry makes it mandatory.

```mermaid
flowchart LR
  subgraph Presentation["Presentation (layers D/E)"]
    PDP[pdp.main] --- GRID[products.grid] --- CART[cart.page] --- CO[checkout.page] --- DL[download.access]
  end
  subgraph Commerce["Commerce services (apps/server/src/modules/commerce)"]
    PRICE[pricing + tax] --- STOCK[inventory reservation] --- PAY[payment provider adapter] --- SHIP[shipping rates] --- DELIV[digital delivery tokens] --- ORD[order state machine]
  end
  Presentation -- read: ProductView / quote --> Commerce
  Presentation -- write: placeOrder / requestDownload (via API) --> Commerce
```

### 7.1 Service businesses

| Need | Pages / components | Data source | Status today |
|---|---|---|---|
| Homepage | hero, services summary, trust, CTA | profile | exists |
| Services | `services.cards` / `list` / `table`, per-service detail (optional) | Brain services | exists, single list |
| Pricing | `pricing.tiers` or a price column in the services table | Brain services with prices | partial |
| Booking / inquiry | `inquiry.form` (exists), `booking.request` (request a time, the owner confirms; no real calendar sync at $0) | inquiry API in `host.ts` | inquiry exists, booking new |
| About | `about.text` / `about.media` | Brain description | exists |
| Team | `team.grid` (only if team facts exist) | Brain, new fact type | new |
| Testimonials | `testimonials.quotes` (only from real, consented reviews; never generated) | Brain or inbox, new | new |
| Galleries | `gallery.mosaic` / `strip` | media library | exists |
| Contact | `contact.details` | Brain | exists |
| Map | `map.static`: an address plus a link to an external map, no third-party embed (privacy and CSP) | Brain address | new |

### 7.2 Physical product stores

| Need | Design | Status today |
|---|---|---|
| Homepage | hero, featured collection, categories, trust (shipping, returns) | partial |
| Collections / categories | `collection.header` + `products.grid`; a category taxonomy on products | new (products have no categories yet) |
| PDP | `pdp.main`: gallery (product images only), price, stock flag, variants, add to cart, shipping and returns summary | new (only cards and rows today) |
| Product images | media role `productImage` / `productGallery` attached to the product in the catalog, not to the page (the R0 bug 5 distinction) | partly: catalog images exist |
| Search | static index generated at publish; client-side search without a server | new |
| Filters | category, price range, in stock; client-side over the same index | new |
| Cart | `cart.page` + `site.js` (exists) | exists |
| Checkout | `checkout.page` → `placeOrder` with stock reservation (exists) | exists |
| Inventory | `inventory_levels` + reservation (exists); low-stock warnings in G | exists |
| Shipping | `shipping_*` rates (exists); a shipping policy page is required when shipping is enabled | exists |
| Payment providers | a `PaymentProvider` interface: `createPayment`, `verifyWebhook`, `refund`. Today's `pay-sim` (HMAC webhook) becomes one adapter, and cash on delivery another. Real providers are future funded adapters; no card data is ever stored (already tested: "no card columns") | simulator only |

### 7.3 Digital product stores

| Need | Design | Status today |
|---|---|---|
| Presentation | hero, product grid, `pdp.main` with format, size and licence notes | partial |
| PDP | as physical, but without shipping; shows what the buyer receives and a licence summary | new |
| Checkout | the same checkout, with the shipping step skipped | exists |
| Secure delivery | expiring tokens (72 h), a download limit, files served from private storage, never from public media | exists in `commerce.ts` |
| Download permissions | a token is bound to the order line; refund or cancel revokes it | partial (revocation to be added) |
| Customer access | magic-link access to "my downloads" per email, without passwords; rate limited | new |
| Order history | `order.status` (exists) extended into a list for the magic-link session | partial |

---

## 8. Generation and editing workflows (owner-facing)

**Generation:**
1. The builder checks the Brain for gaps and asks only about the gaps that block a good site (for example "Do you have opening hours?").
2. It shows 3 proposals that are distinct by rule, each with a one-line "why".
3. The owner picks one, and a draft version is created.
4. A guided pass over remaining warnings (missing alt text, missing prices).
5. Preview on phone, tablet and desktop.
6. Publish request → approval → publish.

**Editing:**
1. Free text or voice.
2. The resolver returns understood, ambiguous and unsupported clauses separately.
3. If anything is not safe, nothing is applied and the owner gets a question or an explanation. This is R0 behaviour.
4. Otherwise a diff preview is shown.
5. The owner confirms, and a new version is created.
6. Rollback is one click.

Direct manipulation, such as clicking a heading in the preview to edit it, produces the *same* ops as text commands, so there is one validation path.

---

## 9. Quality benchmark

This benchmark measures *our* output against fixed criteria. It does not claim equivalence with any other product.

### 9.1 Dimensions (each scored 0–4; automated where marked)

| # | Dimension | How it is measured |
|---|---|---|
| 1 | Schema and structural validity | auto: zod plus structural checks, pass/fail (must be 100%) |
| 2 | Accessibility | auto: contrast of every pair used, alt text, heading order, focus styles, keyboard reachability (Playwright); manual screen-reader spot check |
| 3 | Responsiveness | auto: no horizontal overflow at 360/390/768/1280px; tap targets ≥ 44px; manual look |
| 4 | Visual hierarchy and typography | manual rubric: one clear H1, a scale is used, line length, rhythm |
| 5 | Brand fit | manual: palette and type suit the industry and tone; brand colour preserved (auto) |
| 6 | Content truth | auto: every phone, price, address and hour traces to a fact or catalog row; 0 invented facts |
| 7 | Content usefulness | manual: does the page answer what, where, how much and how to act |
| 8 | Conversion path | auto plus manual: a primary action above the fold on the phone; contact or buy reachable in ≤ 2 clicks |
| 9 | SEO basics | auto: title and description length, unique titles, sitemap, canonical, JSON-LD validity |
| 10 | Performance | auto: HTML+CSS+JS bytes per page under budget; no render-blocking third-party requests; image sizes |
| 11 | Variety | auto: pairwise distance between the 3 proposals across the axes in section 5; manual "would a person call these different?" |
| 12 | Edit reliability | auto: command suite (successful / failed / ambiguous / incorrectly applied); *incorrectly applied must be 0* |
| 13 | Commerce correctness (stores) | auto: prices from the catalog, stock reservation, checkout totals, download token rules, shipping page present |

### 9.2 Method: one brief, several directions

For each brief:
1. Build a `BrainSnapshot` and catalog from the brief (synthetic data only).
2. Generate proposals for **every** direction that fits the category, plus the 3 default proposals.
3. Run the automated dimensions on every output. Record the per-dimension score and the raw numbers in `docs/audit/benchmark/<date>.json`.
4. Take screenshots at 390px and 1280px. Two reviewers score the manual dimensions blind, without knowing the direction or the build. Disagreements of more than 1 point are discussed and recorded.
5. Run the edit script for that brief (10 to 15 instructions, mixed Serbian and English) and record the outcomes.
6. Compare to the previous run. Any drop in dimensions 1, 6, 12 or 13 blocks the change. Other drops need a written justification.

### 9.3 Synthetic briefs (≥ 10, all fictional)

| # | Category | Brief |
|---|---|---|
| 1 | Service | Dental practice in Novi Sad, 3 dentists, emergency hours, price list for 12 treatments |
| 2 | Service | One-person bookkeeping office, Serbian and English clients, no photos, inquiry form only |
| 3 | Service | Hair salon with online booking requests, gallery of 20 owner photos, 4 stylists |
| 4 | Service | Plumbing and heating repair, 24/7 phone, service area of 5 towns, no prices online |
| 5 | Service | Yoga studio, weekly class schedule, 3 membership tiers, testimonials *missing* (must not be invented) |
| 6 | Physical store | Bakery with 15 products, cash on delivery, local delivery only, daily stock |
| 7 | Physical store | Handmade ceramics shop, 40 products in 5 categories, product galleries, shipping across Serbia |
| 8 | Physical store | Bicycle parts shop, 300 products, search and filters required, some items out of stock |
| 9 | Digital store | Online course seller, 4 video courses, download plus access period, refund policy |
| 10 | Digital store | Stock-template seller (fonts and presentation templates), licence tiers, 60 products |
| 11 | Digital store | Single e-book author site, one product, about page, newsletter *unsupported* (must say so) |
| 12 | Mixed edge | Florist with both services (wedding decoration) and products (bouquets): tests category choice and plan merge |

---

## 10. Reusable existing modules

| Module | Keep as | Note |
|---|---|---|
| `design.ts` `contrast`, `ensureContrast`, `inferBrandColor`, `artSvg` | the base of `tokens.ts` | correct and tested |
| `design.ts` `DIRECTIONS` | seeds for directions | extended with axis metadata |
| `schema.ts` zod approach, `SECTION_TYPES` | v1 schema plus migration source | v1 stays readable forever |
| `editor.ts` (R0) | `RuleResolver` | split into lexicon, rules and plan; command suite kept |
| `applyOps` | op applier | new op types added |
| `quality.ts` | the first checks in `validate/` | |
| `site_versions` immutability trigger, `gateway.ts`, approvals, audit | layer H unchanged | |
| `host.ts` (CSP, rate limits, preview tokens, sitemap and robots) | serving layer | |
| `commerce.ts` (pricing, reservation, order states, delivery tokens, webhook HMAC) | commerce services | payment becomes an adapter interface |
| `public/site.js` | island scripts | split per island |
| `ai/models.ts` local-model detection (localhost only) | discovery for `LocalModelResolver` | |
| demo adapter `apps/web/src/demo/site.ts` | runs the same engine in the browser | must keep working after each phase |
| Tests: `site_editor.test.ts` (180), `commerce_sites.test.ts`, `units.test.ts`, demo tests, both E2E suites | regression baseline | |

## 11. Modules requiring replacement

| Module | Why | Replaced by |
|---|---|---|
| `render.ts` `renderSection` switch plus one big CSS string | every fix touches one shared file; variants are hard to test in isolation (R0 bugs 3 and 4 lived here) | per-component renderers plus a CSS collector |
| `generator.ts` (3 fixed orderings, `INDUSTRY_COPY`) | little variety; copy is not tied to facts | profile → planner → composer |
| `theme` shape in `SiteDoc` v1 | too few tokens for real design control | `tokens` in v2 (v1 still read through migration) |
| Section addressing by type in `PatchOp` | ambiguous when a page has two sections of the same type | stable section ids |
| Owner editor UI in `Website.tsx` (textarea plus iframe) | no diff, no direct manipulation | editor with plan preview and diff (later phase) |

---

## 12. Proposed implementation phases

These are summarized here; the detail is in the roadmap.

| Phase | Name | Core output |
|---|---|---|
| 0 | Immediate stabilization (R0 done; R0.1 follow-ups) | bugs fixed, command suite, honest outcomes |
| 1 | Renderer reconstruction | per-component renderer with identical HTML for v1 documents |
| 2 | Component system | registry, slot schemas, v2 schema plus migration |
| 3 | Generation engine | profile, planner, tokens, composer, variety rules |
| 4 | Conversational editing | resolver interface, id addressing, diff preview, new ops |
| 5 | Service sites | booking request, team, testimonials (real only), map link, pricing tiers |
| 6 | Physical stores | categories, PDP, search and filters, payment adapter interface |
| 7 | Digital stores | digital PDP, customer access, revocation, order history |
| 8 | QA and validation | validator families, benchmark harness, visual review set |
| 9 | Future AI | optional local-model resolver, then fine-tuning if funded |

## 13. Technical risks

| Risk | Impact | Mitigation |
|---|---|---|
| v1 → v2 migration changes how existing sites look | owner trust | golden HTML tests on every seed site; v1 versions never rewritten |
| Component count grows faster than tests | regressions like R0 bugs 3 and 4 | a component is not merged without empty/single/many tests and a visual check |
| Variety rules produce clashing combinations | low quality | fit rules per industry; manual review set; benchmark dimension 11 paired with 4 and 5 |
| Rule resolver plateaus on unseen phrasing | owner frustration | log of unrecognized phrasings (local, text only); optional local model later |
| A local model invents facts or unsafe ops | trust and safety | proposer only; JSON schema; validator; content-truth check; approval gate unchanged |
| Commerce logic leaks into presentation | pricing or stock bugs | `ProductView` boundary enforced by lint or import rules and tests |
| Static demo diverges from the server engine | broken demo | the demo build and its E2E run in every phase's exit criteria |
| Client-side search does not scale to large catalogs | slow pages | index size budget; above the threshold, server search (needs hosting, i.e. funding) |
| Real payment and hosting are simulated | not production-ready | explicit adapter interfaces now; real integrations listed as funded work |

## 14. Zero-budget development boundaries

**Allowed without spending money:**
- all layers A–H in TypeScript;
- the existing dependencies (zod, Fastify, React, Vite, vitest, Playwright, Postgres in the dev script);
- self-hosted system fonts;
- deterministic SVG art;
- the local simulator for payments and hosting;
- synthetic test data;
- optional local inference only on hardware that already exists and only on localhost.

**Not allowed under $0:**
- paid or external AI APIs;
- hosted model endpoints;
- sending any tenant data off the machine;
- third-party font, map or analytics embeds;
- paid stock imagery;
- real payment providers;
- real domains or hosting;
- GPU rental.

## 15. What requires future funding

- Production hosting, CDN, domains and TLS for customer sites.
- Real payment provider integrations (and the compliance work they bring).
- GPU hardware or hosting for multi-tenant model inference.
- Fine-tuning runs and building and reviewing the training dataset.
- Professional design review and usability testing with real business owners.
- Accessibility audit by specialists.
- Server-side search for large catalogs.
- Map tiles or embeds, if a provider is chosen.
