# 09 — Business Brain

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Proposed |

## Purpose

Central, owner-controlled knowledge base per business; the single source of truth the AI may present as fact.

## 1. Structure

- **Facts** (`brain_facts`): typed categories — identity, description, services, products, prices, hours, locations, contact, policies (returns, cancellations, delivery), FAQ, brand (colours, logo, tone of voice), audience, website info.
- **Documents**: uploaded files and their extracted text, linked to candidate facts.
- **Rules** (`business_rules`): owner instructions ("Nikad ne obećavaj termin isti dan").
- **Index** (`knowledge_chunks`): embeddings for retrieval, tagged with category and status.

## 2. Truth model

| Status | Meaning | AI may state to customers? |
|---|---|---|
| unverified | Extracted/inferred, not confirmed | **No** (may ask owner) |
| confirmed | Owner confirmed or entered | Yes |
| rejected | Owner marked wrong | No; kept to avoid re-suggesting |
| outdated | Superseded or past validity | No |

Conflicts (two confirmed values for a single-valued fact) block the newer confirmation until resolved.

## 3. Ingestion pipeline

1. Upload → size/type allow-list → magic-byte check → stored outside web root → (optional) malware scan → parse in a sandboxed worker with time/memory limits.
2. Extraction by model into **candidate facts** with source spans.
3. Website/social analysis (owner's own URLs, with permission) → fetched via Research agent, treated as untrusted.
4. Owner review UI → confirm/edit/reject.

## 4. Retrieval

- Hybrid: structured lookup for typed facts (hours, prices) + vector/keyword search for free text.
- Always filtered by `business_id` (RLS + explicit filter) and by status (`confirmed` for customer-facing use).
- Responses carry fact IDs for validation and UI citations.

## 5. Deletion

Delete fact/document → remove chunks/embeddings → invalidate caches → audit entry without content.

## Acceptance criteria

- Customer-facing answers contain only confirmed facts (eval suite).
- Deleting a fact makes it unretrievable in the next request (test).
- Malicious document corpus (oversized, zip bombs, script-laden PDFs, injection text) handled without execution or leakage.

## Open questions

- Q-14 whether to allow automated "public information research" beyond the owner's own pages in MVP.
