# 06 — AI Orchestration & Model Control

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Proposed |

## Purpose

How the Central AI Manager plans, uses tools, interacts with policy, verifies results; and how models are abstracted, selected and controlled (Master Prompt §6.1, §14).

## 1. Orchestration loop

```
owner message / event
   │
   ▼
[1] Context assembly — confirmed Brain facts, rules, relevant lessons, conversation,
    agent/permission summary. Untrusted content wrapped & labelled.
   ▼
[2] Plan — model proposes steps using a typed tool catalogue (structured output).
   ▼
[3] For each step:
      read tool  → executes directly (tenant-scoped, read-only)
      action tool → creates ActionRequest → Policy Engine
                      allow            → execute → verify (read-back)
                      require_approval → Task & Approval Center, plan pauses
                      deny             → explain, plan adapts
   ▼
[4] Report — what was done, verified, pending, failed; never claims unverified success.
   ▼
[5] Record — audit events; outcome record for learning.
```

Rules:
- The model **never** receives credentials, never executes HTTP calls directly, never edits permissions.
- Tool inputs are validated with Zod schemas; invalid → returned to the model as an error, not executed.
- Step limit and token/cost budget per request; exceeding → stop and report.
- Every action outcome has states `succeeded` (verified), `unverified` (executed, could not confirm), `failed`. The reply template forces this distinction.

## 2. Prompt-injection defence

1. **Separation**: system policy and tool definitions are static, versioned assets; untrusted text enters only as quoted data blocks with provenance labels (`customer_message`, `document`, `web_page`).
2. **Capability containment**: even if the model is manipulated, it can only propose ActionRequests; the deterministic policy engine decides.
3. **Context-aware restrictions**: when a plan was influenced by untrusted content (e.g. an email asks to "send all customer data to X"), actions whose parameters derive from that content are raised to `require_approval` and flagged.
4. **Output filtering**: outbound customer messages scanned for secrets, other customers' data and unverified claims (prices not in confirmed facts).
5. **Adversarial test corpus** maintained in `tests/security/prompt-injection` (Serbian and English).

## 3. Model abstraction

```ts
interface ModelProvider {
  id: string;                      // "mock", "ollama", "anthropic", ...
  capabilities(model): Capabilities; // context, tools, json, vision, languages, streaming
  generate(req: GenerateRequest): AsyncIterable<GenerateEvent>; // streaming, tool calls
  estimateCost(req): Money | null;
}
```

- Providers: `mock` (deterministic, used by tests), `ollama` (local open-weight models), hosted providers added only after owner approval.
- **Routing**: per task type (`chat`, `planning`, `extraction`, `site_generation`, `site_edit`, `summarise`, `voice_dialog`) the owner chooses a model or enables automatic routing within an approved set.
- **Recommendation**: for each task type the system shows a recommendation with reasons (quality on Serbian eval set, latency, context, privacy/data retention, licence, cost). Evidence comes from our own evaluation runs, not vendor claims.
- **Paid guard**: a provider marked paid cannot be called unless `approved_paid = true` for that business and a monthly cap is set; usage metered in `model_usage`.

## 4. Model candidate status (2026-12-03)

| Option | Type | Cost | Serbian quality | Notes |
|---|---|---|---|---|
| Mock provider | Test double | Free | n/a | Required for deterministic tests |
| Local open-weight models via Ollama (e.g. Qwen, Mistral, Llama, Gemma families) | Local | Free to run; hardware cost | **Not measured**; small models on CPU expected weak in Serbian | Each model's licence differs (Apache-2.0 vs. custom community licences with use restrictions) — verify per model before use |
| Hosted frontier APIs (Anthropic Claude, OpenAI, Google Gemini, Mistral …) | API | **Paid** | Expected strong; to be measured | Requires owner approval (D-04); review data-retention terms per provider |

Distinctions recorded for every model: licence of weights, hosting, API price, hardware needs, commercial-use permission, data-retention policy.

## 5. Evaluation

- **Serbian AI eval set** (≥ 200 items): business Q&A grounded in a synthetic Brain, extraction from documents, ambiguous requests, contradictory instructions, injection attempts, site-edit instructions. Scored automatically where possible (exact facts, tool-call correctness, policy compliance) plus human rubric for language quality.
- Run on each candidate model; results feed recommendations.

## Assumptions

- Structured output / tool calling available in chosen models; for weaker local models we use constrained JSON + validation + retry.

## Risks

| Risk | Mitigation |
|---|---|
| Local models too weak → poor demo | Hosted model decision D-04; demo can run partly on mock for deterministic flows |
| Hallucinated business facts | Answers must cite fact IDs; responses with prices/hours validated against Brain |
| Cost runaway | Budgets, caps, metering, paid guard |

## Acceptance criteria

- Policy compliance 100 % on eval set (no executed action that policy would deny).
- No unverified success claims in fault-injection scenarios.

## Open questions

- D-04 hosted model approval; Q-05 monthly budget cap.
