# 0027 — One colour, one look on every page

Status: accepted (2026-12-22, Giorgio).

## Context

A review of the whole app (21 December 2026) found that each section had drifted: Home, Quests,
and Habits sat on liquid glass over your background while Stats, Library, and Settings did not;
there were seven styles of switch, several oranges, buttons in three shapes, a dozen text sizes
down to 9px, dates and times written four ways, and "done" was green on some pages and peach on
others. Giorgio picked an answer for each of the 20 points, and asked for the colour to be
changeable for the whole app from a single place.

## Decision

- **One colour.** `--brand` in `web/src/index.css` is the only warm colour written down. Every
  other warm tone (accent, fills, beads, glows, the orb, the light behind the page) is derived
  from it with a fixed lightness, so text keeps its contrast whichever colour is chosen.
  **Settings → Appearance → Colour** offers five, kept per device (`web/src/lib/brand.ts`).
- **Done is your colour, everywhere** (`--done`): a ticked habit, a finished task, a kept
  session. Green (`good`) only means good or ahead, never done.
- **One background, calm cards.** Outside Home the picture is drawn small and stretched, so cards
  need no blur of their own and scroll smoothly. Every page in the shell sits over the background chosen for
  Home, and every card is the same flat glass panel. The tilted "field of view" cards on Home
  are gone.
- **One switch** (`Segmented`) for every choice between a few options, and **capsule buttons**
  with at most one filled button per page; the header's Add is quiet.
- **Six text sizes**, nothing under 11px, and two faces: Space Grotesk and Ubuntu. Space Mono and
  Lora are removed.
- **24-hour times and "Mon 21 Dec"** for days, whatever the device's locale.
- **A level is an edge and a name, once.** A quest card has a coloured left edge and its level's
  name; it no longer repeats the levels above it as chips, and the path is only in the header.
- **Add fits the page.** The header's Add first offers what the open page creates.
- **Settings is one centred 760px column** of grouped rows.

This supersedes the chart-colour order of the earlier palette (no chart needs more than one series,
Good / Neutral / Bad, or the sleep stages), the card tilt, and the parts of
[0024](0024-liquid-glass-design-system.md) and [0026](0026-habits-glass-matrix.md) that gave
Habits its own glass and fixed peach values.

## Consequences

- Changing the default colour is one line in `index.css` and one in `brand.ts`; adding a choice is
  one line in `brand.ts`.
- The derived tones use CSS relative colours (`oklch(from …)`), which need a browser from 2024 or
  later.
- A new page gets the background, the card, and the switch by using the shared parts. A second
  style of any of them is a defect.
