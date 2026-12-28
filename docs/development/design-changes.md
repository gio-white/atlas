# Design changes

A new or changed design is agreed before it is built
([decision 0037](../decisions/0037-designs-start-in-the-playground.md)).

1. **Draft it in the playground**: an interactive page made of Atlas's own components with sample data,
   so it looks and answers like the app. Nothing real is in it. Giorgio says what to change in the
   conversation, and the draft follows.
2. **Repeat** until Giorgio agrees with it. Keep today's version beside the draft to compare.
3. **Build it in Atlas** in one branch: as project code, not as the playground's patches, with tests
   and docs. Leave out what has no real data behind it, and say so.
4. **Bring the playground up to date** with what was built, so the next draft starts from the app.

What a draft leaves open goes under Open notes, and leaves the list when a later draft settles it.

Fixes that change no design (a bug, a larger touch area with the same look) need no draft.

## Open notes

For the next draft of Home:

- **The month and This week overlap** (Giorgio, 2026-12-27): both show the days of the current week and mark today. Ideas:
  the month becomes the way to move through time, with a quiet mark on days that hold something and the shown
  week highlighted, and This week loses its day numbers and follows the week you pick there; or the month folds to
  its heading and This week carries the calendar.
- **Your day and This week overlap** (Giorgio, 2026-12-27): both list today's sessions. Ideas: your day is
  about now (what is on, what comes next, how much of the day is left), and This week is about the
  balance: hours per day or per goal against what you planned, with today's column opening the dial;
  or This week shows only the other days.
- The dial could then drop its list, which gives the ring more room.
- Phone: denser without clutter, and its own arrangement rather than the desktop's cards in a column.
  It must stay fast: one request, and only the arrangement in use is drawn.

For the next draft of Prism:

- Setting up areas and what counts in them, changing or ending the running season, and the longer trend are drafted
  (28 December 2026) and wait for Giorgio's word ([Prism](../domain/prism.md#screens)).
