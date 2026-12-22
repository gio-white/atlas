# 0029 — Sessions go one way to Google, into a calendar of Atlas's own

Status: accepted (2026-12-22, Giorgio).

## Context

Google calendars were read only ([0015](0015-google-calendar-read-only-oauth.md)), so a planned
session was visible only in Atlas. Giorgio was offered sending sessions one way, syncing both ways,
or keeping it read only, and chose sending.

## Decision

- Atlas makes a calendar called "Atlas" and writes only there. The scope is
  `calendar.app.created`, which cannot reach any calendar Atlas did not make, so a bug here cannot
  damage your own calendars.
- Atlas is the source. Changes made in Google to its events are put back; events you add to that
  calendar are left alone.
- State is compared, not events relayed: a background worker sends the difference between the
  sessions and what Google was last sent. No route or service has to remember to call it.
- Off by default for an account already connected, since it needs a new permission.

## Consequences

- Moving a session in Google Calendar does nothing lasting. Two-way sync would need rules for
  conflicts, and for what an event means for its task.
- Deleting the Atlas calendar in Google is read as "stop", not repaired.
- Changes arrive within about 10 seconds, while the computer Atlas runs on is awake.
