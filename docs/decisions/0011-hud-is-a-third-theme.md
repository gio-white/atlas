# 0011 — HUD is a third theme; the quest layouts are shared by every theme

Status: accepted (2026-12-05, the owner's answer when the "Cadence HUD" quest mock-ups arrived).

## Context

The owner supplied five mock-ups for the Quests destination (Main quests, Side quests, Inbox,
Plan, and a goal page) in a dark heads-up-display style: a cyan accent on blue lines, Space
Grotesk headings, Ubuntu text, Space Mono figures, glowing cards and headings, and a grid behind
the page. Atlas already had Light and Dark themes with one violet accent
([design system](../product/design-system.md#colour)), and the mock-ups also carried decorative
text ("KPI SYNC 98.4%", "SYS LINK ONLINE", "TERMINAL // READY") and another product name.

## Decision

- **HUD is a third theme**, next to Dark and Light in Settings → Appearance. It is stored as
  `atlas-theme = hud`, and `<html>` gets both `dark` and `hud`, so everything written for dark
  applies to it and only the tokens differ. Light and Dark are unchanged.
- **The layouts belong to every theme.** The Quests pages take the mock-ups' structure (an 8/4
  split with panels on the right, header cards, the side quests status panel, Plan's day panel,
  a goal's Time and sessions) whatever the theme. The look (colours, fonts, glow, grid) is HUD's.
- **One accent still holds in HUD**: cyan replaces violet; meaning colours keep their meanings.
- **The mock-ups' decorative and jargon text is left out**, since it breaks
  [UX writing](../product/ux-writing.md), and so are its product name and icon set: Atlas keeps
  its name and its lucide icons.
- **New panels show only what the API computes.** Time logged and the estimate left come from
  `GET /views/goals/{id}/time` ([time blocks](../domain/time-blocks.md#rules-and-calculations));
  the side quests status sums the counts the API already sends per item.

## Consequences

- Glow and the grid are tokens that are `none` outside HUD (`--glow-text`, `--glow-accent`),
  and headings read `--font-display`, so components never test which theme is on.
- A future theme is a token block in `web/src/index.css`, a value in `web/src/lib/theme.ts`, and
  the boot script in `web/index.html`.
