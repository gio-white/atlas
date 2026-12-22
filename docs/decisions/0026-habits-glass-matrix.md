# 0026 — Habits is a Liquid Glass weekly matrix, animated with Motion

Status: accepted (2026-12-21, Giorgio).
Amended by [0031](0031-home-is-the-day-on-a-dial.md) on Habits on Home.

## Context

Giorgio sent a mockup and a written spec for the Habits page: a "Weekly calendar" matrix in the
app-wide Apple Liquid Glass style, with peach pills and checkmarks for Done days, a glass column
over today, a circular target gauge per row, spring and ripple interactions, drag to paint,
and an expandable detail per habit (heatmap, pace bar with a quick stepper, a note for the day,
a trend sparkline, a focus shortcut). He also asked for a smaller version on Home that opens
the same detail. The spec names React, Tailwind CSS, and Framer Motion.

## Decision

- The Habits page's main element is the matrix (`HabitMatrix`); the left habit list and the
  colour bars of [decision 0013](0013-habits-one-page-week-calendar.md) are gone. New habit is in
  the header, archived habits are listed at the bottom, and `?habit=` now opens a habit's detail
  (the stats still narrow to it).
- Done is a lit peach pill with a check (Giorgio's mockup), not a green bar; Missed is a muted
  recessed pill, not soft red, as the spec asks. The other states keep their meaning.
- Animation uses **Motion** (`motion`, imported from `motion/react`; Framer Motion's current
  name), shared with the app-wide Liquid Glass work. Presets live in `web/src/lib/motion.ts`;
  every animation falls back to a 150ms fade under `prefers-reduced-motion`.
- A day can carry a short **note** (schema 21, `habit_note`), a stored fact beside the marks,
  never part of how the day is judged. It is not the Quests Inbox: an Inbox note is unlinked, a
  day note belongs to one habit and day.
- The heatmap reads 13 weeks through `GET /views/habit/{slug}?days=91`; every figure in the
  detail (streaks, Kept, target, trend) comes from the server, so the SPA still computes no
  streak, pace, or Habits kept.
- The target stepper only exists where a count exists ("× a week", "× a month") and changes the
  rule from today, like Edit does.
- Spec items not built: XP rewards (Atlas has no XP; the ring shows the percentage), per-habit
  emoji icons (habits keep their time-of-day icon), and a "this month" figure beside the week's
  (the detail shows Kept, last 4 weeks, which the server already computes).

## Consequences

- One more runtime dependency (`motion`) in `web/`.
- Home's Habits card is a mini matrix on the week view; it falls back to the day rows only when
  the week cannot load.
