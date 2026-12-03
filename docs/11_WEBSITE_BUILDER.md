# 11 — AI Website Builder

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Proposed — feasibility assessed, architecture requires approval (D-06) |

## Purpose

Specify a Website Builder that produces **personalised**, accessible, fast sites for service businesses, physical-product stores and digital-product stores, editable through conversation, with versioning and owner-controlled publishing (Master Prompt §8).

## 1. Feasibility assessment

| Question | Assessment |
|---|---|
| Can an LLM generate personalised sites reliably? | Yes, **if** it generates a structured document against a rich component/design system rather than free-form HTML. Free-form HTML generation is unreliable for accessibility, security (XSS), consistency and targeted edits. |
| Can sites avoid looking generic with reusable components? | Yes, through (a) many section **variants** per component type, (b) a generated **design-token system** (palette, type scale, spacing, radius, shadow, motion), (c) layout composition rules per industry/audience, (d) content written from the actual Brain. Uniqueness is measured (see §7). |
| Targeted conversational edits? | Yes — edits are **patch operations** on addressable nodes; untouched nodes are byte-identical. |
| Images | Owner uploads first; otherwise licence-safe sources only (to be decided, Q-16). AI image generation is optional and may be paid. |
| Hardware | Generation is LLM-bound; rendering/static export is cheap. |

**Conclusion: feasible** with the "Site Document + design system + renderer" architecture below.

## 2. Architecture

```
Brain facts + owner brief
      │
      ▼
[Strategy]  industry/audience analysis → site type, page map, conversion goals
      ▼
[Design directions ×3]  token sets + layout grammar + tone (each with rationale)
      ▼
[Composition]  pages → sections (component type + variant) → props (content)
      ▼
Site Document (JSON, schema-validated)  ──►  [Quality gates]  ──► version stored
      │                                         a11y · SEO · perf · links · facts
      ▼
[Renderer]  React components → static HTML/CSS (+ minimal JS islands: cart, chat/voice widget)
      ▼
Preview host (draft URL)  ── approval ──►  Publish target (local host in MVP)
```

### 2.1 Site Document (simplified)

```json
{
  "schemaVersion": 1,
  "locales": ["sr-Latn"],
  "theme": { "tokens": { "color": {...}, "font": {...}, "space": {...}, "radius": {...} }, "direction": "warm-editorial" },
  "pages": [
    { "id": "p_home", "slug": "/", "seo": { "title": "...", "description": "..." },
      "sections": [
        { "id": "s_hero1", "type": "hero", "variant": "split-image-left",
          "props": { "heading": "...", "sub": "...", "cta": { "label": "Zakaži", "action": "booking" }, "image": "m_123" } }
      ] }
  ],
  "commerce": { "enabled": true, "mode": "physical" },
  "widgets": { "chat": true, "voice": false }
}
```

- Every node has a stable `id`; content props reference Brain fact IDs where applicable (prices, hours) so updates to facts can propagate with owner approval.
- No raw HTML in props; rich text is a restricted Markdown subset sanitised at render.

### 2.2 Component library

Section types (MVP): header/nav, hero, services list, service detail, pricing table, gallery, testimonials (owner-provided only — never fabricated), team, about, FAQ, contact/map, opening hours, booking/inquiry form, product grid, product detail, category listing, cart, checkout, digital download page, blog/news (S), promo banner, footer, legal pages (privacy, terms — templates to be reviewed by a lawyer).

Each type has 3–6 visual variants; all variants accessible by construction (semantic HTML, focus order, contrast checked against tokens).

### 2.3 Design token generation

- Palette from brand colours (or derived from logo) → generated scales with **contrast validation** (WCAG AA for text pairs); failing palettes are adjusted automatically.
- Typography pairs from a curated list of open-licence fonts (SIL OFL), with full **Latin + Serbian Cyrillic** coverage (č ć ž š đ, Ђ Љ Њ Ћ Џ) — verified per font.
- Spacing/radius/shadow/motion presets parameterised by direction (minimal, bold, editorial, playful, luxury, technical…).

### 2.4 Proposals

Three directions generated in parallel, deliberately diverse (different layout grammar and token families), each with rationale, home + one inner page preview. Recommended one chosen by rubric (fit to audience, brand fit, conversion structure) — rationale shown.

### 2.5 Conversational editing

1. Intent classification (content change, style change, structure change, new page, commerce change).
2. Target resolution (page/section IDs; ambiguous → ask, or show candidates with highlights).
3. Model emits **patch ops**: `add_section`, `remove_section`, `move_section`, `update_props`, `set_variant`, `update_tokens`, `add_page`, `update_seo`.
4. Patch validated (schema, references, a11y constraints) → new draft version → diff view.

### 2.6 Versions, publish, rollback

- Versions immutable; rollback = new version copied from old.
- Publish = ActionRequest `site.publish` (always approval) → static build → atomic switch of the live pointer → post-publish smoke test (HTTP 200, key pages, no console errors) → automatic revert if smoke test fails.

## 3. Hosting & domains

| Step | MVP | Later |
|---|---|---|
| Hosting deployment | Local `site-host` | Approved provider via connector (static hosting / VPS) |
| Domain connection | Documented manual DNS workflow | Hostinger API (official REST: domains, DNS, VPS); GoDaddy API (eligibility to test); Namecheap API (eligibility thresholds + IP whitelist) |
| DNS configuration | Instructions + verification check (DNS lookup) | Automated via provider API with approval |
| SSL | n/a locally | Let's Encrypt (free) via host; never purchased without approval |
| Status | Deployment state machine per target | Same |

"Mint" hosting provider: not identified — owner to clarify (Q-17). No domain/hosting purchase without approval.

## 4. Quality gates (every version)

| Gate | Tool | Threshold |
|---|---|---|
| Accessibility | axe-core on rendered pages (Playwright) | 0 serious/critical violations |
| Performance | Lighthouse (mobile) | Performance ≥ 90, CLS < 0.1, LCP < 2.5 s (local) |
| SEO | Lighthouse SEO + own checks (title/description lengths, `lang`, hreflang, sitemap, canonical, structured data validity) | ≥ 95 |
| Links | crawler | 0 broken internal links |
| Facts | prices/hours/contact in pages match confirmed Brain facts | 0 mismatches |
| Language | Serbian spell/grammar check (tool TBD, licence to verify) + script consistency (Latin vs Cyrillic) | No mixed script unless configured |
| Security | CSP headers, no inline event handlers, sanitised content | Pass |

## 5. Multilingual

Locales per site; content per locale; hreflang; language switcher; machine-translated content flagged "needs review" until the owner confirms.

## 6. Serbian script

Owner chooses Latin (default proposal) or Cyrillic or both; transliteration utility for Serbian is deterministic (one-to-one mapping, with care for digraphs Lj/Nj/Dž in Latin→Cyrillic).

## 7. Measuring "not generic"

- Structural diversity: section sequence edit distance between proposals and across a test corpus of 30 synthetic businesses.
- Visual diversity: perceptual hash distance of screenshots.
- Human review rubric (owner + 2 reviewers) on a sample.

## Risks

| Risk | Mitigation |
|---|---|
| Sites look templated | Variant breadth, token generation, diversity metrics as a test |
| LLM produces invalid documents | Schema validation, repair loop, deterministic fallbacks |
| Fabricated testimonials/claims | Hard rule: testimonials/reviews only from owner-provided content |
| Image licensing | Licence field required on every media asset |

## Acceptance criteria

- 30 synthetic businesses (10 per category) → all generated sites pass gates; diversity metrics above thresholds; edit-scenario suite (≥ 50 edits) changes only targeted nodes.

## Open questions

- D-06 architecture approval; Q-16 image sources; Q-17 "Mint" provider; Q-18 default script (Latin/Cyrillic).
