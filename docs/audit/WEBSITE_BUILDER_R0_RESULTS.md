# Website Builder — R0 stabilization results

| | |
|---|---|
| **Date** | 2026-12-04 |
| **Branch** | `claude/nice-cray-fodtt3` (based on `main` 901e370) |
| **Scope** | Fix the six bugs found in [`WEBSITE_BUILDER_DEEP_DIAGNOSTIC.md`](./WEBSITE_BUILDER_DEEP_DIAGNOSTIC.md) at their source, and add regression tests |
| **Out of scope** | No reconstruction, no LLM, no new dependencies. The application top navigation from the previous phase was not touched |

> **What the parser is.** The conversational editor is still a **deterministic rule parser**. It is not a language model and does not "understand" language in general. R0 made it larger, stricter and more honest. It did not make it intelligent.

---

## 1. Summary

| # | Bug | Status | Root cause | Fix |
|---|---|---|---|---|
| 1 | A style change discarded the brand colour | ✅ Fixed | `applyOps` `setDirection` called `buildTheme(dir, undefined)` in both branches of a ternary, and the theme had no field to remember the brand colour | The theme now stores `brandColor` and `accentColor`. `buildTheme` uses them for every direction (with contrast correction only). Older documents are handled by `inferBrandColor` |
| 2 | „tamnoplava” was applied as plain blue | ✅ Fixed | Colour words were checked with `includes` in object order, so `plav` matched before `tamnoplav`. "tamno plava" (two words) was never joined | An ordered colour lexicon with word boundaries, compound colours first, joining of "tamno/svetlo + colour", and English names. 38 colour words are tested |
| 3 | The product "list" layout rendered every product twice | ✅ Fixed | `render.ts` rendered the list rows **and then** a full card grid for the `list` variant | A dedicated `productRow` renderer. Each product is rendered exactly once in every layout, with the same cart button and data |
| 4 | The ✓ badge stretched into a full-width bar | ✅ Fixed | `.badge` sits inside `.card`, a flex column with the default `align-items: stretch` | `.badge` and `.num` opt out of stretching (`align-self:flex-start; width:auto`). Verified in a browser at desktop and phone width |
| 5 | "Add a product picture" added a decorative gallery | ✅ Fixed (safe refusal / clarification) | The section word list mapped `slik` (image) to `gallery`. Product images live in the catalog, which the builder does not edit | Image intents are handled first and never create a gallery. A named product → points to the catalog image field. No product, or several matches → asks for clarification. Hero / about / background image → unsupported (explained). "Product gallery" → products section in grid layout. "Add gallery" → decorative gallery (unchanged) |
| 6 | The command parser was unreliable (9/20 unrecognised, 3/20 misapplied) | ✅ Substantially improved | A single regex chain with substring matching. The first rule wins; there was no ambiguity detection, a silent fall-back to other pages, and partial application of half-understood instructions | The parser was rewritten (§3). Every clause gets an explicit outcome. Ambiguous, unsupported and refused clauses apply **nothing**. The full instruction is applied only when every part is understood |

Two more defects were found **during R0** and fixed:

| # | Defect | Root cause | Fix |
|---|---|---|---|
| 7 | "promeni tekst dugmeta" was treated as an SEO title edit | The word `dug**meta**` contains `meta` | Word boundaries on `seo`, `meta` and `search` |
| 8 | Demo: when chat or voice was blocked, the message said "preview" | `notAppliedMessage` received `safe: true` from the inner result | Pass `safe: false` |

There was also one process error, now corrected. In the middle of R0, my typecheck verification read the exit code of a `| tail` pipe instead of `pnpm typecheck`. That hid a real error: `b` was not in scope in the demo `CommandTab`. The demo browser E2E caught it, because 4 steps failed. It was fixed (`b` is now passed as a prop) and re-verified with the real exit code (`typecheck exit=0`).

---

## 2. Changes per bug

### Bug 1: brand colour

**Files:**
- `apps/server/src/modules/sites/schema.ts`: `theme.brandColor?` and `theme.accentColor?`. Both are **optional**, so documents saved before R0 still validate.
- `apps/server/src/modules/sites/design.ts`: `buildTheme(direction, brand?, accent?)` and `inferBrandColor(theme)`.
- `apps/server/src/modules/sites/editor.ts` (`applyOps`):
  - `setDirection` keeps the brand colour, the accent and the text size;
  - `setTheme` records an explicitly chosen main or accent colour.
- `apps/web/src/demo/site.ts`:
  - `setDirection` prefers the site's own colour over the profile colour;
  - `setColors` records chosen colours.

**Behaviour:**

| Situation | Result |
|---|---|
| Changing the style (any of the 8 directions) | The main colour stays the brand colour. It is lightened or darkened only as much as WCAG contrast needs on that direction's background (3:1 vs. background, 4.5:1 for button text). On light backgrounds it is unchanged |
| Owner sets a colour explicitly ("promeni boju u …", colour picker) | That colour becomes the brand colour and survives later style changes |
| Background colour | Deliberately **not** preserved across style changes. The background is part of what a style is |
| Legacy documents without `brandColor` | A main colour that differs from the preset is treated as the brand colour |

### Bug 2: colour parsing

**File:** `editor.ts` (`COLOR_LEXICON`, `colorFrom`). 23 colour entries in Serbian and English, plus 3- and 6-digit hex.

Recognised colours:
- Blues: plava, tamnoplava/teget/navy, svetloplava.
- Greens: zelena, tamnozelena, svetlozelena, mint, maslinasta, tirkizna.
- Reds and pinks: crvena, bordo, narandžasta, koral, roze.
- Purples: lila, ljubičasta.
- Neutrals and others: zlatna, žuta, braon/smeđa, krem, siva, crna, bela.

Other details:
- **Targets:** glavna boja, akcenat, pozadina. "Button colour" changes the main colour and says so explicitly.
- **Text colour** is refused with an explanation, because it is derived from the background for contrast.

### Bug 3: product layouts

**File:** `render.ts`. New helpers `productRow`, `cartButton`, `productImage`, `price`, `digitalBadge`. Products in the `list` variant render once, as `.prow` rows with a mobile stacking rule. Every product carries `data-product` so tests can count it.

### Bug 4: badge

**File:** `render.ts` CSS. `.badge{…align-self:flex-start;flex:none;width:auto;max-width:max-content}`, and `.num{…align-self:flex-start}`.

**Measured** after the fix on the local host (`basta-i-dom`):

| Width | Badge | Card |
|---|---|---|
| Desktop | 27px | 255px |
| Phone | 27px | 350px |

Screenshots are in `docs/audit/builder-screens/r0/`.

### Bug 5 and 6: parser

**Files:**
- `editor.ts`: parser rewrite.
- `sites.ts`, `ai/manager.ts`, `demo/site.ts`: apply only when `safe`.
- `pages/Website.tsx`, `demo/pages/Builder.tsx`: show the clarification message.

---

## 3. How the conversational parser works now

1. **Clauses.** The instruction is split on `.`, `;`, new lines and "i / and / pa / zatim / then" + verb. Quoted text is masked first, so `"Šišanje i farbanje"` or `"Dobro došli. Zakažite"` are never split.
2. **Normalisation.** Cyrillic → Latin and diacritics removed. Quoted text is removed before rules run, so the words inside quotes never trigger a rule.
3. **Ordered intent rules.** Each clause is checked in this order:
   1. refusals and unsupported global operations;
   2. features;
   3. images;
   4. colours;
   5. theme mode;
   6. typography and spacing;
   7. text content;
   8. unsupported section types;
   9. layout;
   10. move;
   11. remove;
   12. add;
   13. variant cycle;
   14. style direction;
   15. targeted hints.
4. **Explicit outcome per clause.**

   | Outcome | Meaning | Applied? |
   |---|---|---|
   | `ok` | Understood; produces patch ops | Yes, when the whole instruction is safe |
   | `noop` | Understood; nothing needs to change | — |
   | `ambiguous` | Partly understood; a question is asked | No |
   | `unsupported` | Understood but not possible yet; explained | No |
   | `refused` | Not allowed, e.g. deleting the whole site or removing the home hero | No |
   | `unrecognized` | Not understood | No |

5. **Category per clause:** design, content, section, image, feature or other.
6. **Targeting is explicit.** Only sections on the **current page** are edited:
   - A section on another page → the parser names that page instead of silently editing it. Before R0, "change the heading" on the Kontakt page edited the **home** hero.
   - Two sections of the same type on one page → ambiguous.
7. **`safe` flag.** An instruction is applied only if **every** clause is `ok` or `noop`. One unclear part blocks the whole instruction, and the message says so. Document validation (zod), owner approval (gateway) and immutable versions are unchanged.
8. **New capabilities**, within the existing schema:
   - English equivalents.
   - Relative moves ("stavi galeriju iznad usluga" / "move the gallery above the services").
   - Explicit layouts ("prikaži proizvode kao listu", "show services as cards").
   - Full-width hero (→ `banner` variant).
   - About text and section texts.
   - Hero button text.
   - SEO description phrasings.
   - Style adjectives ("topliji", "more modern", "playful", "minimalist").
   - "Luxurious" → the nearest preset ("Elegantno"). If the site is already Elegantno, the parser asks whether to use "Tamno i luksuzno" instead of guessing.
9. **Honest refusals** for things the schema cannot do yet:
   - testimonials/reviews, team, map, blog, video, newsletter;
   - new pages;
   - translation;
   - hero or about photos;
   - text colour.
   - For testimonials, the message also says that reviews will not be invented.

---

## 4. Test results (executed in this session)

| Suite | Command | Result |
|---|---|---|
| Typecheck (all packages) | `pnpm typecheck` | **exit 0** |
| App build | `pnpm build` | **OK** |
| Demo build | `pnpm build:demo` | **OK** |
| Server unit + integration (Postgres, synthetic data) | `pnpm test` (vitest, 9 files) | **291 passed, 0 failed, 0 skipped**. Before R0: 110 |
| ↳ new: `apps/server/test/site_editor.test.ts` | | 180 passed |
| ↳ new integration test in `commerce_sites.test.ts` | | 1 passed. Through the real API, a half-understood or unsupported instruction creates no version; a product-image request is routed to the catalog; tamnoplava + style change keeps `#1d3d6e` |
| Demo unit tests | `pnpm test:demo` | **23 passed**. Before R0: 19. +4 R0 tests |
| Demo browser E2E (Playwright, built demo) | `node tests/e2e/demo.mjs` | **19/19 passed**. Before R0: 18. New step 7b: badge width at desktop and phone, tamnoplava = `#1d3d6e`, brand colour kept after "make it more modern", unsupported command leaves the site unchanged |
| Full-stack browser E2E | `node tests/e2e/run.mjs` | **18/18 passed**. Covers: Website Builder NL edit → new version, 3 proposals, store checkout with the payment simulator, site chat, voice, responsive 390px, dark theme, emergency stop, tenant isolation |
| Secret scan | `pnpm check:secrets` | **OK** |
| Visual check (Playwright, local host + rendered list layout) | scratch script, not committed | Badge 27px in 255px / 350px cards. List layout: 3 products, 3 unique, no horizontal overflow at 1280px or 390px |

**Not executed:**
- Automated accessibility scanner (axe/Lighthouse): it would need a new dependency.
- The voice service suite (`pnpm test:voice`): unrelated to the builder.

No test was skipped.

### 4.1 Structured command suite: actual numbers

Source: `apps/server/test/site_editor.test.ts`. Machine-readable report: [`website-builder-r0-command-report.json`](./website-builder-r0-command-report.json).

There are 114 command cases. **114 matched the expected outcome; 0 did not.** By group:

| Group | Cases |
|---|---:|
| 1. Commands that already worked | 23 |
| 2. Every known failure from the diagnostic | 15 |
| 3. Serbian variations (incl. Cyrillic) | 14 |
| 4. English variations | 17 |
| 5. Image instructions: product image / product gallery / decorative / hero | 8 |
| 6. Ambiguous instructions | 8 |
| 7. Invalid / unsafe instructions (incl. an XSS attempt in quoted text, which renders escaped) | 10 |
| 8. Wrong page / wrong component | 6 |
| 9. Multi-step instructions | 6 |
| 10–11. Held-out phrasings, added after measurement (see 4.3) | 7 |

Clause outcomes across the suite: **79 ok · 16 ambiguous · 16 unsupported · 5 refused · 3 noop · 2 unrecognized**. These are the *expected* outcomes: the suite deliberately contains ambiguous, unsupported and invalid commands.

> **Caveat.** The parser and most of this suite were written together. Passing them shows the parser does what was specified; it does not show it handles phrasings nobody anticipated. That is why §4.3 was measured separately.

### 4.2 The 20 commands from the diagnostic, before and after R0

The document has the same structure as in the diagnostic: elegantno service site with no about or gallery section on the home page.

| Outcome | Before R0 | After R0 |
|---|---:|---:|
| Applied correctly | 8 | **12** |
| Applied **incorrectly** | 3 | **0** |
| Not recognised | 9 | **0** |
| Clarification asked (correct, because the target does not exist or is ambiguous) | — | **4** |
| Honestly refused as unsupported | — | **4** |

**The four clarifications:**
- "luksuznije" on a site that is already Elegantno;
- "dodaj sliku proizvoda" with no product named;
- "promeni tekst o nama" when this page has no about section;
- "stavi galeriju iznad usluga" when this page has no gallery.

On a site that has those sections, the last two apply correctly (tested).

**The four unsupported:** recenzije, testimonijale, new page, translation.

### 4.3 Held-out phrasings (measured before any fix for them)

| Batch | Phrasings | Correct | Unrecognised | Asked although clear | Applied incorrectly | Then |
|---|---:|---:|---:|---:|---:|---|
| 1 | 25 (not used while writing the parser) | **20** | 4 | 1 | **0** | The 5 misses were fixed and added to the suite (group 10) |
| 2 | 25 (expected outcome written **before** running) | **24** | 0 | 1 | **0** | The 1 real miss ("add a contact form") was fixed and added (group 11) |

In batch 2, 23 of 25 matched my pre-written expectation. Of the two mismatches:
- one was my mistake: the test site had no FAQ section, and the parser said so correctly;
- one was a real miss.

**Interpretation:**
- **Unseen phrasings:** after R0, roughly 80–95% are handled correctly, and none so far were applied wrongly.
- **Failure mode:** when the parser fails, it fails *safely*: "not recognised" or a question, never a wrong change.
- **Vocabulary is still finite.** Phrasings outside it will keep appearing. That is the structural limit of a rule parser (see the blueprint, §5).

---

## 5. Files changed in R0

**Server:**

| File | Change |
|---|---|
| `apps/server/src/modules/sites/schema.ts` | `brandColor?`, `accentColor?` on the theme |
| `apps/server/src/modules/sites/design.ts` | `buildTheme` with brand and accent; `inferBrandColor` |
| `apps/server/src/modules/sites/editor.ts` | Parser rewrite; `applyOps` keeps brand, accent and scale |
| `apps/server/src/modules/sites/render.ts` | Product row renderer, badge CSS, mobile row CSS |
| `apps/server/src/modules/sites/sites.ts` | `/edit` passes the product list as context and applies only `safe` instructions |
| `apps/server/src/modules/ai/manager.ts` | The AI manager's site edit applies only `safe` instructions |

**Web:**

| File | Change |
|---|---|
| `apps/web/src/demo/site.ts` | `command` safe-gating; `setDirection` / `setColors` brand handling |
| `apps/web/src/demo/pages/Builder.tsx` | Clarification display; product context |
| `apps/web/src/pages/Website.tsx` | Clarification display |

**Tests:**

| File | Status |
|---|---|
| `apps/server/test/site_editor.test.ts` | New |
| `apps/server/test/commerce_sites.test.ts` | +1 test |
| `apps/web/src/demo/demo.test.ts` | +4 tests |
| `tests/e2e/demo.mjs` | +1 step |

**Docs:**
- this file;
- `docs/audit/website-builder-r0-command-report.json`;
- `docs/audit/builder-screens/r0/*.png`;
- `docs/architecture/WEBSITE_BUILDER_NEXT_GENERATION_BLUEPRINT.md`;
- `docs/architecture/WEBSITE_BUILDER_IMPLEMENTATION_ROADMAP.md`.

**Not touched in R0:**
- `topnav.tsx`, `topnav.css`, `icons.tsx`;
- the shell parts of `App.tsx` and `demo/main.tsx`;
- the generator logic, other than storing the brand colour through `buildTheme`;
- commerce, host, quality gate.

---

## 6. Remaining known issues

None of these are regressions. Most are structural and belong to the reconstruction.

1. **The parser is still rules:**
   - Finite vocabulary; free-form style descriptions map to one of 8 presets.
   - No conversation memory: "make it darker" refers to the current document only.
   - No "the second CTA".
2. **Schema limits that block common requests:**
   - no testimonials, team, map, video, blog or newsletter sections;
   - new pages cannot be added;
   - no hero, about or background photos;
   - the gallery is decorative only;
   - no product detail pages, categories or filters.
3. **Product images** can only be set in the catalog. The builder points there but cannot do it itself.
4. **Generator issues** found in the diagnostic and not in R0 scope:
   - the description is reused as both hero subheading and about body;
   - the `featured` products variant renders like `grid`;
   - the `hours` `compact` variant renders like `table`;
   - `altVar` ignores its type argument;
   - section ids use `Math.random`.
5. **The background colour is not kept across style changes.** This is by design, and the explanation says so.
6. **On dark directions the brand colour is lightened** (contrast). The hue is kept, but it is not the exact hex. This is by design for accessibility.
7. **Rendering performance:** no HTML cache; brain and products are reloaded per page view. Unchanged from the diagnostic.
8. **No automated accessibility scan** (needs a dependency).
