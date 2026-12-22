# 0015 — Google Calendar, read only, through your own OAuth client

Status: accepted (2026-12-09, Giorgio). Extended by [0029](0029-sessions-go-one-way-to-google.md):
sessions are also sent to a calendar of Atlas's own.

## Context

Giorgio wants his Google calendars on the Plan so he can drop unscheduled tasks into free time.
Two ways were offered: paste each calendar's secret iCal address (no Google setup, read only,
updates lag by hours), or sign in with Google (OAuth). He chose Google sign-in.

Atlas is single user and local first ([0001](0001-local-first-single-user.md)), so there is no
shared Atlas client that Google has verified.

## Decision

- Sign in with an OAuth client ("Web application") from Giorgio's own Google Cloud project,
  given to Atlas as `ATLAS_GOOGLE_CLIENT_ID` / `ATLAS_GOOGLE_CLIENT_SECRET`. Scope
  `calendar.readonly` only.
- The refresh token lives in the local database (`google_account`), is never returned by the
  API, and is never exported. Calendar data goes only between Google and this computer.
- Events are read on demand and cached for minutes, never stored: Google stays the source.
- Plain HTTP with the standard library (no Google client library), behind an injectable
  interface so tests never reach Google.

## Consequences

- One-time setup in Google Cloud Console, explained in the app. While the consent screen is in
  Testing, Google expires refresh tokens after 7 days; publishing the app (it stays unverified,
  for one user) avoids the weekly reconnect.
- Connect from the computer Atlas runs on: Google allows `http://` redirects only to
  `localhost`.
- Writing sessions to Google later needs a wider scope and a new consent.

## Update (2026-12-22)

Google now lets a new project's app be **Personal**: only the account that made it can sign in, with
no verification and without the 7-day expiry
([Manage App Audience](https://support.google.com/cloud/answer/15549945)). It is chosen once, when the
project is new, so the setup steps recommend it.
