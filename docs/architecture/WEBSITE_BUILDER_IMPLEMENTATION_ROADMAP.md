# Website Builder — implementation roadmap

Companion to [`WEBSITE_BUILDER_NEXT_GENERATION_BLUEPRINT.md`](./WEBSITE_BUILDER_NEXT_GENERATION_BLUEPRINT.md). The phases are in priority order. A phase starts only when the "must pass before moving on" list of every phase it depends on is green and was actually executed, not assumed.

**Gates that apply to every phase:**
- `pnpm typecheck`
- server vitest
- demo unit tests
- demo E2E (`tests/e2e/demo.mjs`)
- full-stack E2E (`tests/e2e/run.mjs`)
- `pnpm -s check:secrets`
- the R0 command suite with **0 incorrectly applied commands**

Read exit codes directly, never through a pipe. R0 learned this the hard way.

```mermaid
flowchart LR
  P0[0 Stabilization] --> P1[1 Renderer] --> P2[2 Components] --> P3[3 Generation]
  P2 --> P4[4 Editing]
  P0 --> P8[8 QA/validation]
  P8 -. gates .-> P3 & P4 & P5 & P6 & P7
  P3 --> P5[5 Service sites]
  P3 --> P6[6 Physical stores] --> P7[7 Digital stores]
  P4 --> P9[9 Future AI]
  P8 --> P9
```

Phase 8 starts right after phase 0 and runs alongside the others. Its validators and benchmark become the gate for phases 3–7.

---

## Phase 0 — Immediate stabilization

**Status:** R0 is done; see `docs/audit/WEBSITE_BUILDER_R0_RESULTS.md`. R0.1 is the remaining follow-up.

- **Dependencies:** none.
- **Deliverables (R0.1):**
  - A local log of unrecognized and ambiguous instructions, kept as text only with no business data; the owner can opt out.
  - Stable section ids added to v1 sections as an optional field, so phase 4 can start without a schema break.
  - Accessibility checks with what is already installed: a Playwright script that checks focus order and contrast. No new dependency.
  - The remaining issues listed in the R0 results doc, triaged into the phases below.
- **Acceptance criteria:**
  - The command suite stays at 114/114 with 0 incorrectly applied.
  - Every new failure phrasing found gets added to the suite before it is fixed.
- **Risks:** rule growth makes regexes interact, as with "dugmeta" matching "meta" in R0. Mitigation: word-boundaried lexicon entries, with a test per entry.
- **Must pass before moving on:**
  - all global gates;
  - the R0 bug regression tests (brand colour, tamnoplava, list duplication, badge width, product image vs. gallery);
  - the demo E2E step 7b.

## Phase 1 — Renderer reconstruction

- **Dependencies:** phase 0.
- **Deliverables:**
  - `sites/render/` with `page.ts`, `css.ts` (a collector that emits only the CSS for components in use) and `islands.ts`.
  - Each of today's 12 section types moved into its own renderer function and CSS module, with no visual change.
  - Golden tests: every seed site and every generated proposal for the 3 categories renders to the same normalized HTML structure as before. Any difference must be explained and approved in the PR.
- **Acceptance criteria:**
  - Golden tests are green.
  - CSS bytes per page do not increase.
  - CSP is unchanged.
  - The demo works unchanged.
- **Risks:**
  - Hidden coupling inside the current `renderSection`, such as shared counters and class names. Mitigation: move one section type per change.
  - Snapshot tests becoming brittle. Mitigation: normalize whitespace and attribute order.
- **Must pass before moving on:**
  - global gates;
  - golden HTML tests;
  - screenshots at 390px and 1280px of the review set compared by a person;
  - badge and list R0 checks.

## Phase 2 — Component system

- **Dependencies:** phase 1.
- **Deliverables:**
  - `registry.ts` and the `Component` contract (blueprint §4).
  - Slot zod schemas per component.
  - `SiteDoc` v2 and the v1 → v2 migration, run on read and never rewriting stored versions.
  - `ProductView` boundary type.
  - An import rule test: no component imports `commerce/`.
- **Acceptance criteria:**
  - Every v1 seed and proposal migrates and validates.
  - Rendering after migration matches phase 1's golden output.
  - Every component has tests for empty, single and many items.
- **Risks:**
  - The migration loses data, for example custom texts in unusual fields. Mitigation: a round-trip property test over randomized valid v1 documents.
  - Schema strictness blocks old drafts. Mitigation: a migration failure is reported and keeps the v1 render path for that version.
- **Must pass before moving on:**
  - global gates;
  - migration round-trip tests;
  - the import boundary test;
  - an existing draft still editable and publishable end to end, which `run.mjs` already covers.

## Phase 3 — Generation engine

- **Dependencies:** phase 2; phase 8 validators for structure, accessibility and content truth.
- **Deliverables:**
  - `profile.ts`, `planner.ts`, `tokens.ts` (OKLCH ramps, written in-house) and `composer.ts`.
  - Variety axes and fit rules.
  - Proposal distance function: the 3 proposals must differ on at least 3 axes.
  - Gap questions shown to the owner.
  - `INDUSTRY_COPY` used only as labelled suggestions.
- **Acceptance criteria:**
  - All 12 benchmark briefs generate valid sites in every fitting direction.
  - Content truth: 0 invented facts.
  - Variety: distance threshold met.
  - Same brief and seed give identical output.
  - Brand colour preserved across directions, as R0 bug 1 requires.
- **Risks:**
  - Ugly combinations. Mitigation: fit rules plus a human review set.
  - Planner adds sections without data. Mitigation: an intent is dropped when its data needs are unmet, with a test per intent.
- **Must pass before moving on:**
  - global gates;
  - the benchmark run with dimensions 1, 2, 3, 6 and 11 recorded, and none of 1, 6 or 13 regressed;
  - the human review set screenshotted and scored by two reviewers.

## Phase 4 — Conversational editing

- **Dependencies:** phase 2 (ids, slots); it can run in parallel with phase 3.
- **Deliverables:**
  - `IntentResolver` interface.
  - `editor.ts` split into lexicon, rules and plan.
  - Ops address sections by id.
  - New ops: `setSlot`, `setComponentVariant`, `setToken`, `attachMedia(role)` with the roles product image, product gallery, decorative and hero.
  - Follow-up context: "make it darker" refers to the same target as the previous turn.
  - Diff preview in the owner UI and the demo.
  - Direct manipulation (click to edit) emits the same ops.
- **Acceptance criteria:**
  - The command suite grows to at least 200 cases covering every R0 category (previously working, known failures, Serbian variants, English variants, ambiguous, invalid, wrong page or component, multi-step).
  - 0 incorrectly applied commands.
  - Ambiguous cases name the options.
  - Each media role is tested so it can never fall back to another role.
- **Risks:**
  - Follow-up context applies an edit to the wrong section. Mitigation: context expires after one turn or a page change, and the diff preview is always shown.
  - Diff noise. Mitigation: a semantic diff by section and slot, not a JSON diff.
- **Must pass before moving on:**
  - global gates;
  - the extended command suite with real numbers reported (success, failed, ambiguous, incorrectly applied);
  - the E2E flow edit → preview → confirm → rollback in both owner app and demo.

## Phase 5 — Service business websites

- **Dependencies:** phases 3 and 4.
- **Deliverables:**
  - `booking.request`: the visitor requests a time and the owner confirms in the inbox. No external calendar.
  - `pricing.tiers`.
  - `team.grid` and `testimonials.quotes`, shown only when the facts exist and are confirmed or consented.
  - `map.static` as an address plus an external link, with no embed.
  - Per-service detail pages, which are optional.
- **Acceptance criteria:**
  - Benchmark briefs 1–5 and 12 pass all automated dimensions.
  - Brief 5 shows no testimonials and tells the owner why.
  - Booking requests are rate limited and audited.
- **Risks:**
  - Owners expect a real calendar. Mitigation: the UI calls it a request, not a confirmed booking.
  - Fake testimonials. Mitigation: a validator rejects testimonials without a source record.
- **Must pass before moving on:**
  - global gates;
  - the service benchmark subset;
  - booking-request API tests: tenant isolation (RLS), rate limit, audit row.

## Phase 6 — Physical product stores

- **Dependencies:** phase 3. Payment work also depends on the existing `commerce.ts`.
- **Deliverables:**
  - Product categories (migration plus admin UI).
  - Collection pages.
  - `pdp.main` with a product gallery, stock flag and variants.
  - Static search index plus client filters.
  - `PaymentProvider` interface, with `pay-sim` and cash on delivery as adapters.
  - Low-stock and missing-image warnings in the validator.
- **Acceptance criteria:**
  - Briefs 6–8 pass.
  - Checkout totals equal server quotes in every test.
  - Overselling is still impossible; the existing tests are kept.
  - Search works on 300 products within the page budget.
  - No card data is stored; the "no card columns" test is kept.
- **Risks:**
  - The search index grows too big. Mitigation: a size budget, with a fallback message above the threshold.
  - Payment interface leaks provider specifics. Mitigation: two adapters, the simulator and COD, written first.
- **Must pass before moving on:**
  - global gates;
  - all commerce tests: reservation, webhook signature, amount, replay;
  - the store benchmark subset;
  - the PDP E2E at phone and desktop.

## Phase 7 — Digital product stores

- **Dependencies:** phase 6 (shared checkout and PDP).
- **Deliverables:**
  - Digital PDP with what the buyer receives and the licence.
  - Checkout with no shipping step.
  - Token revocation on refund or cancel.
  - Magic-link customer access, with "my downloads" and order history.
  - Files served only from private storage.
- **Acceptance criteria:**
  - Briefs 9–11 pass.
  - Token expiry, download limit and revocation are tested.
  - Magic links are single-use and rate limited.
  - Brief 11 reports newsletter as unsupported.
- **Risks:**
  - Link sharing and piracy. Mitigation: download limits and per-order tokens; stronger DRM is out of scope.
  - Sending email costs money. Mitigation: at $0, the link is shown on the order page and logged locally. Real email is funded work.
- **Must pass before moving on:**
  - global gates;
  - the delivery-token test suite;
  - a security review of the access flow, covering token entropy, timing and enumeration.

## Phase 8 — QA and validation (continuous; starts after phase 0)

- **Dependencies:** phase 0.
- **Deliverables:**
  - The `validate/` families: schema, structure, accessibility, SEO, content truth, commerce and performance.
  - Benchmark harness: a script that runs the briefs, writes `docs/audit/benchmark/<date>.json` and takes screenshots.
  - Human review set.
  - Synthetic brief fixtures (12).
- **Acceptance criteria:**
  - The harness runs locally with no network.
  - The results are reproducible.
  - Each check has tests for both passing and failing input.
- **Risks:**
  - Automated scores get mistaken for quality. Mitigation: the manual dimensions are always reported next to them, and no "equivalent to product X" claims are made.
- **Must pass before moving on** to gate others: the harness runs green on the current output, and its baseline numbers are recorded.

## Phase 9 — Future AI integration

- **Dependencies:** phases 4 and 8.
- **Deliverables:**
  - **Free:** `LocalModelResolver` behind a feature flag. It is localhost only, reuses the `ai/models.ts` detection, is constrained to the `ParseResult` JSON schema, and is called only when rules return unrecognized or ambiguous. Copy drafting from confirmed facts is checked by content truth.
  - **Funded:** a fine-tuning dataset of synthetic and consented instruction → plan pairs; fine-tuning runs; hosted inference.
- **Acceptance criteria:**
  - With the flag off, behaviour is identical.
  - With it on, the command suite shows 0 incorrectly applied commands and strictly fewer unrecognized ones.
  - Every model suggestion passes through the validator and approval.
  - No network egress beyond localhost, verified by a test.
  - The licence of each model is recorded.
- **Risks:**
  - Hallucinated ops. Mitigation: a schema plus a validator, and the model is a proposer only.
  - Latency on CPU. Mitigation: rules stay first, the model is optional, and there is a timeout that falls back to "ambiguous".
  - Licence terms. Mitigation: a manual licence review before any model is enabled.
- **Must pass before adoption:**
  - global gates;
  - an A/B comparison on the command suite and benchmark dimension 12, with the flag off and on;
  - a privacy test that confirms no outbound requests.

---

## Priority summary

1. Phase 0 R0.1 and the start of phase 8: cheap, and they protect everything after.
2. Phase 1 → 2: the structural foundation; no visible change for owners.
3. Phases 3 and 4 in parallel: the biggest visible gains in quality and reliability.
4. Phase 5 → 6 → 7: category depth.
5. Phase 9: only after the validator and benchmark make AI output measurable.
