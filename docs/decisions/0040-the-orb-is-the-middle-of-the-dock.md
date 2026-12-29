# 0040 — The orb is the middle of the dock, and its menu opens round it

Status: accepted (2026-12-27, Giorgio, over four drafts of a clickable prototype for phone and desktop).
Replaces the curved rail of [0034](0034-curved-rail-and-pinned-goals.md) and changes what the dock of
[0021](0021-bottom-dock-navigation.md) holds.

## Context

The orb floated over every page, in a corner, beside a dock with seven icons. The two did related things in
two places, the orb's tools were flat, and each new page or tool asked for another icon. A longer arc for the
rail was tried and turned down. Giorgio asked for one thing: the orb as part of the bar, at its centre and
slightly larger, with an easy way through many features and back.

## Decision

- The orb sits in the middle of the dock. A press speaks to Atlas.
- Dragged up or held, it grows and its menu opens round it: near the thumb on a phone, a little below the middle
  on a computer. It works in one movement or in several presses.
- An area you choose moves into the orb, which takes its colour, and its own sections open round it.
- Every section can be pressed anywhere. The menu has no rim and no lines: one glow that fades into the page.
  The section you point at is lit by a beam from the orb in its colour, which turns from one to the next
  (Giorgio, 2026-12-28: first a round button, which stood out too much, then a glow round each icon).
- It must feel immediate, so it is drawn once and only moved and faded: no live blur of the page.
- Close and Back have a fixed place at the bottom, on every level where they can do something.
- The dock keeps three pages on each side of the orb, two on a phone, with names there. The rest is in the menu.

## Consequences

- Library, Tools and Settings on a phone, and Settings on a computer, are one level away instead of in the dock.
- The orb can no longer be dragged to another place, and "Home only" is gone from its setting: a dock that
  changed from page to page would be harder to learn. With the orb off the dock holds everything again.
- A new page or tool goes into the menu (`useOrbMenu.tsx`) and does not make the dock longer.
