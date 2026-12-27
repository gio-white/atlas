# 0034 — The orb opens a curved rail, and Home shows the goals you pinned

Status: accepted (2026-12-24, Giorgio's picks in the third round of Home drafts: "Curved rail" and
"Streams on top"). Completes [0031](0031-home-is-the-day-on-a-dial.md). The streams are replaced by a line
per goal in [0037](0037-designs-start-in-the-playground.md); pinning stands. The rail is replaced
by the menu of [0040](0040-the-orb-is-the-middle-of-the-dock.md).

## Context

The orb opened a plain menu that had little to do with it. Home listed four goals by their order in
Main quests, with a bar and a next step each: not which ones matter now, nor whether they move.

## Decision

- The orb's tools sit on a rail that bends round it. Tiles grow under the pointer and make room for
  each other, as in the Dock on a Mac, and the nearest one answers. A press opens the tools; a hold or
  the right button the pages, where one movement can open, choose and go.
- The rail and its tiles are one body: the glass widens round the tile you are on and settles as you
  leave it, and its edges and ends fade into the page (Giorgio, after seeing the first version, where a
  grown tile stood out over a rail of one width).
- A quick drag still moves the orb, so a hold, not a drag, starts the slide to a page.
- Up to three goals are pinned to Home, in order. The pins are on the server, not on the device, since
  which goals come first is about the goals and should be the same on phone and computer.
- Home shows for each how it is fed this week, and for the open one a forecast from the progress of
  the last six weeks. It says when there is nothing to go by.

## Consequences

- Schema 23 adds `goal.pin_rank`. With no pins, the first three active goals show.
- Progress on an earlier day is worked out from today's tree, since past trees are not kept: a task
  added since makes the earlier figure lower than it was at the time.
- The rail is drawn from motion values, a path and a mask each frame, only while it is open.
