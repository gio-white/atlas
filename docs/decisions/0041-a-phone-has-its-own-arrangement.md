# 0041 — A phone has its own arrangement

Status: accepted (2026-12-28, Giorgio, on a draft in the playground,
[decision 0037](0037-designs-start-in-the-playground.md)).

## Context

On a phone Atlas showed the desktop's cards in one column. Home was very long, the header took two rows, habits
had small ticks, Plan put its tasks above the day, and windows opened in the middle of the screen, out of a thumb's
reach. Making everything smaller would not have helped: a phone is used for different things, mostly to see what is
on and to tick it.

## Decision

Under 48rem (`usePhone` in `web/src/lib/useMediaQuery.ts`) five things are arranged for a phone:

- **The header** is one row: the section's tabs by short names, and a round Add.
- **Home** is about half as long, today first. No clock or tools follow you down the page.
- **Habits** opens on today, with a large tick a habit. A habit's month opens large, to tick any of its days.
- **Plan** shows the day; its tasks wait in a bar under it.
- **Prism** has Sleep, Screen time and Energy as seven-day averages in one card.

Every window slides up from the bottom, with its buttons in view.

## Consequences

- Only the arrangement in use is drawn, from the same requests, so neither device pays for the other.
- The rules, words and windows are shared; what differs is where things stand. A page without an arrangement of its
  own still follows the width of the screen.
- A change to Home, Habits, Plan or the header has two places to look at. The parts both use (`DayDial`,
  `HabitTiles`, `PlanGrid`, the detail windows) are one component each, so a rule is changed once.
- What a phone leaves out stays reachable: the month from the date, Style in Settings → Appearance, Focus and Full
  screen from the orb's menu and Tools, statistics on a habit's page.
