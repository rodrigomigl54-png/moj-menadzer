# 17 — UI/UX & Design System

| Field | Value |
|---|---|
| Version | 0.1 |
| Date | 2026-12-03 |
| Status | Proposed |

## Purpose

Information architecture, interaction principles and the design system of the owner application (Master Prompt §15).

## 1. Principles

Premium, calm, minimalist; one primary action per screen; plain Serbian; subtle playful accents (micro-animations, friendly empty states) without reducing clarity. Foundable.com may inspire tone/quality only — no copying of its interface or branding.

## 2. Information architecture (proposed adjustment)

The 15 sections from the Master Prompt are kept, grouped into 5 navigation groups to reduce cognitive load (functionality unchanged):

| Group | Sections |
|---|---|
| **Početna** | Overview (dashboard), AI Manager (also available as a persistent side panel everywhere) |
| **Komunikacija** | Inbox, Customers, Social Media |
| **Prodaja i prisustvo** | Websites & Stores, Marketing |
| **Rad i automatizacija** | Tasks & Approvals, Automations, Reports |
| **Znanje i kontrola** | Business Brain, Learning, Integrations, AI Models & Agents, Settings & Security |

Reason: 15 flat items overwhelm on mobile; grouping keeps every section one tap away. The **emergency stop** and **pending approvals count** are always visible in the top bar.

Mobile: bottom bar with Početna, Inbox, AI (centre), Zadaci, Meni.

## 3. Dashboard

Cards: business snapshot (inquiries, orders, revenue — simulated), pending approvals, important conversations, AI activity feed (what agents did, verified/unverified badges), automation status, integration health, alerts, recommendations (with "why").

## 4. AI conversation panel

Text input + push-to-talk/continuous voice toggle; streaming responses; inline **action cards** (proposed action, policy outcome, approve/reject); citations to Brain facts; clear states: "radim…", "čeka odobrenje", "završeno ✓ (provereno)", "izvršeno, nije potvrđeno", "neuspešno".

## 5. Design system

- Tokens: colour (light/dark), typography (open-licence font with full Serbian Latin + Cyrillic), spacing (4-pt), radius, elevation, motion (reduced-motion respected).
- Components: Radix-based primitives styled with Tailwind; owned in `packages/ui`.
- Themes: light/dark with system default; contrast AA verified automatically for token pairs.
- Accessibility: keyboard navigation, focus visible, screen-reader labels in Serbian, target sizes ≥ 44 px on touch.
- Localisation: ICU message format; Serbian plural rules (one/few/other) handled by `Intl.PluralRules`.

## Acceptance criteria

- Wireframes for all 15 sections approved in Phase 2; axe-core 0 serious violations; visual regression snapshots for light/dark × 3 breakpoints.

## Open questions

- D-10 IA grouping approval; Q-23 brand name/logo/colours for Moj Menadžer itself.
