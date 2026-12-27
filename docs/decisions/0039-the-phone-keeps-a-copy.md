# 0039 — The phone keeps a copy, and sends a few changes later

Status: accepted (2026-12-27, Giorgio's pick 3 A in the phone review: "Installable, and it opens
without the computer").

## Context

Atlas runs on a computer that sleeps. On the phone that meant an error page, often first thing in the
morning, which is when habits are ticked. Hosting Atlas online was ruled out earlier: the data stays on the
computer.

## Decision

- **The web app is installed as it is**, with a manifest and a service worker. No app store, no
  second app. (The iPhone app of [0035](0035-your-own-iphone-app-is-the-end-point.md) is for sending
  Health and Screen Time.)
- **The phone saves the server's answers, not a database.** It shows them as they were. It works out
  no streak, target or progress, so the rules stay in one place ([0002](0002-progress-computed-on-read.md)).
- **Only changes that can't clash wait on the phone**: a habit's day, its note, a new Inbox task, a
  typed capture. Completing or moving a quest item depends on what else is on the computer, so it isn't
  among them.
- **No library.** The worker is about 80 lines, and the rest is ordinary code in the page that can be
  tested.

## Consequences

- Your data is also on the phone, in the browser's storage, protected by the phone's lock. Removing
  the app from the Home Screen removes it, with anything not sent yet.
- The computer is the only place that decides. If a habit was changed on the computer meanwhile, the
  phone's later answer for that day wins, since it is sent as if it were made then.
- iOS may clear a web app's storage when the phone is short of space.

See [without the computer](../architecture/offline.md).
