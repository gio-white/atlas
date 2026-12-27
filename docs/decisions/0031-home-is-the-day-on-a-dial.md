# 0031 — Home is the day on a dial, with one orb and up to six habits

Status: accepted (2026-12-22, Giorgio's picks over three rounds of drafts). Amends
[0021](0021-bottom-dock-navigation.md) and [0024](0024-liquid-glass-design-system.md) on the dock's
look, [0025](0025-canvas-glass-orb.md) on where the orb sits, and
[0026](0026-habits-glass-matrix.md) on Habits on Home. The wide layout, the focus tools on Home and the
number of habits are changed by [0037](0037-designs-start-in-the-playground.md).

## Context

In Home's hero only the month earned its place: the clock told the time and nothing else, and the
large orb was decoration. To confirm asked about sessions without saying what it meant, away from
the week they belonged to. Habits showed eleven rows of small pills that were hard to read at a
glance.

## Decision

- The clock is a 24-hour ring with midnight at the top that also shows daylight, sleep, and
  sessions. Beside it, what comes next can be started: the timer runs for the session's length and
  marks it done.
- One quote a day with its author replaces the greeting and the line of the day. The name in
  Settings had no other use, so it is gone.
- One orb, the floating one, on every page. Its colour says what it hears, and it moves slowly.
- To confirm is part of This week: a session without an answer is a striped block, and one row asks
  about the oldest.
- Habits on Home are tiles, up to six that you choose. Days past the target show as a second gold
  ring; the server counts them (`target.extra`), and Habits kept does not change.
- Sleep and Screen time come second, before the week and habits.
- The focus tools can be hidden, and the dock follows their style.

## Consequences

- Sunrise and sunset are computed in the browser for the time zone's city, so no location is
  needed; they can be some minutes off.
- Which habits show and whether the tools show are kept per device, like the rest of Appearance.
- The orb's tools and the Quests card were chosen later:
  [0034](0034-curved-rail-and-pinned-goals.md).
