# 0037 — Designs are agreed in a playground first; Home uses the width

Status: accepted (2026-12-27, Giorgio: "every time that I point to redo the design [...] we can update
it and work there before moving into the implementation"). Changes the layout and the Quests card of
[0031](0031-home-is-the-day-on-a-dial.md) and [0034](0034-curved-rail-and-pinned-goals.md), and the icon tiles
of [0021](0021-bottom-dock-navigation.md).

## Context

Designs were chosen from pictures and options, built, and then changed again after Giorgio used them.
Home on a wide screen left room unused, its Quests card took a lot of height for little, habits
were hard to size, and buttons had more than one kind of corner. For Home we tried another way: an
interactive copy made of Atlas's own components with sample data, changed draft by draft in a
conversation. Three drafts in one afternoon settled what is described here.

## Decision

**How designs change.** Every redesign starts in the playground. It is built here only once Giorgio
agrees with the draft ([design changes](../development/design-changes.md)).

**Home**, from the third draft:

- From 64rem three rows: the month, your day, Sleep above Screen time; This week and Habits; Quests.
  The month has the date, so your day names it only for another day.
- Habits are square tiles, three by two, or four by two with more than six. Past that the last
  tile leads to the Habits page.
- Quests is a line per pinned goal with everything in it. The streams and the road you had to open are gone.
- The focus tools leave Home for a page of their own, **Tools**, in the dock. The clock bar that came
  down on a scrolled phone is gone with them, as are the setting and the orb's switch for them.

**Buttons**, on every page: words sit in a capsule, an icon alone in a circle.

## Consequences

- The balance figure and the Energy card of the draft waited for their scores; they came with [0038](0038-prism-areas-seasons-and-energy.md).

- A phone keeps its order of cards. A denser one is drafted next.
- `GET /views/pinned-goals` still answers `sessions`, `gained` and `ambitions`, which Home no longer
  shows; they stay until the next drafts are settled.
- The `atlas-home-tools` choice in the browser is no longer read.
