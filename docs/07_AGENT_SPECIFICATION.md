# 07 — Agent Specification

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Proposed |

## Purpose

Define what an agent is, the agent contract, and each specialist agent's tools, default autonomy and risks.

## 1. Agent contract

An agent is **configuration + prompt assets + a tool allow-list**, executed by the shared orchestrator. Agents are not separate processes and hold no credentials.

```ts
interface AgentDefinition {
  key: AgentKey;                 // "website_builder", ...
  name: { sr: string; en: string };
  purpose: string;
  readTools: ToolKey[];          // tenant-scoped reads
  actionTools: ActionType[];     // produce ActionRequests only
  defaultAutonomy: "observe" | "recommend" | "autonomous";
  maxAutonomy: AutonomyLevel;    // hard ceiling the owner cannot exceed in MVP
  dataAccess: DataCategory[];    // e.g. ["brain", "customers.minimal"]
  riskNotes: { sr: string; en: string }[]; // shown when enabling
}
```

Disabling an agent removes its tools from the catalogue and makes the policy engine deny its ActionRequests; other modules continue to work.

## 2. Agents

| Agent | Key action tools | Default autonomy | Max autonomy (MVP) | Data access | Main risks |
|---|---|---|---|---|---|
| Central AI Manager | delegates; `task.create` | recommend | autonomous (non-consequential only) | summary of all modules | over-reach → mitigated by policy |
| Website Builder | `site.draft.create`, `site.patch`, `site.publish`* | recommend | autonomous for drafts; publish always approval | brain, media | publishing wrong info |
| E-commerce | `product.upsert`, `inventory.adjust`, `order.update_status`, `refund.create`* | recommend | autonomous for drafts; prices/refunds always approval | catalogue, orders | financial impact |
| Customer Communication | `message.send`, `message.reply_suggest` | recommend | autonomous for transactional/support within consent & limits | customers.minimal, conversations | spam, wrong recipient, legal |
| Customer Management | `customer.upsert`, `followup.create`, `customer.delete`* | recommend | autonomous for create/update | customers | over-collection |
| Business Analysis | none (read-only) | observe | observe/recommend | aggregates | misleading conclusions |
| Voice | `inquiry.create`, `handoff.request` | autonomous within config | autonomous within config | brain (confirmed), minimal customer capture | speaking unverified info |
| Automation | `automation.propose` | recommend | propose only | event history | silent automation creep |
| Research | `web.fetch_public` (allow-listed) | observe | recommend | none private | injection from web content |
| Social Media | `post.draft`, `post.publish`* | observe | recommend | brand, media | reputation |
| Marketing & Ads | `campaign.recommend` | observe | recommend | ad metrics (sim) | spending money |

\* = always requires explicit approval in MVP regardless of autonomy settings.

## 3. Explaining restrictions

When the owner enables/raises an agent, the UI shows the agent's `riskNotes` (privacy, cost, security, regulatory, performance) and what data it will access, in Serbian. When the AI recommends **disabling** an agent (e.g. repeated failures, unexpected cost), it creates a recommendation with evidence.

## Acceptance criteria

- Policy tests prove each starred action cannot be auto-executed under any configuration.
- Disabling each agent leaves all other E2E flows green.

## Open questions

- Q-12 live human takeover in voice.
