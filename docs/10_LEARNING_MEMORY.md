# 10 — Learning & Outcome Memory

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Proposed |

## Purpose

Let the system improve decisions for a specific business from evidence of its own actions' outcomes — without training general models on private data and without cross-tenant leakage (Master Prompt §13).

## 1. Knowledge categories (strictly separated)

| Category | Source | Scope | Editable by owner |
|---|---|---|---|
| Industry knowledge | Curated public material, versioned with the product | Global, read-only | No (can disable usage) |
| Business knowledge | Business Brain (confirmed) | One business | Yes |
| Customer data | Customer Manager | One business | Yes |
| Operational learning | Lessons from outcomes | One business | Yes |
| Business rules | Owner | One business | Yes |

Stored in separate tables, retrieved through separate functions, labelled separately in model context.

## 2. Workflow

1. **Record** — every executed ActionRequest gets an outcome record template (what metric will tell success, observation window).
2. **Collect** — worker gathers metrics after the window (e.g. reply rate, conversion, campaign CTR — simulated in MVP).
3. **Evaluate** — deterministic statistics first: sample size, baseline comparison, confidence interval / Bayesian posterior; minimum sample thresholds per metric.
4. **Alternative explanations** — check for confounders recorded in context (season, price change, holiday, budget change, tracking outage); model may suggest more, flagged as hypotheses.
5. **Confidence** — low / medium / high from statistical result × data quality × confounder check.
6. **Candidate lesson** — structured record (scope, action, context, outcome, metrics, evidence links, confidence, review date, validity conditions).
7. **Validate** — medium/high-confidence candidates presented to owner (or auto-validated for low-impact categories if owner enables). Low confidence → kept as "observation", not used for decisions.
8. **Use** — validated lessons retrieved for relevant future plans and shown as "based on lesson X".
9. **Review/expire** — scheduled review; lessons expire or are re-tested; contradicting evidence demotes them.

## 3. Guardrails

- No lesson from a single data point; minimum evidence thresholds enforced in code.
- Lessons never leave their business; no aggregation across tenants in MVP.
- No model fine-tuning on customer data.
- A lesson can only *inform* recommendations; actions still go through policy.

## Acceptance criteria

- Scenario tests: a misleading single spike does not produce a validated lesson; consistent multi-period improvement does; contradicting evidence demotes a lesson.
- Cross-tenant retrieval test returns zero foreign lessons.

## Open questions

- Q-15 whether owner wants auto-validation for any lesson category.
