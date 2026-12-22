# Calendars (Google Calendar)

## Purpose

Plan sessions around the rest of your life. Atlas reads your Google calendars and draws their
events beside your sessions on [Plan](time-blocks.md#screens), one toggle per calendar.
It never changes those calendars, and their events are not stored in Atlas: they are read when the
week is shown. If you allow it, Atlas also sends your sessions to Google, one way, in a calendar of
its own called "Atlas", so you see them on your phone and get Google's reminders.

## Concepts

- **OAuth client** — the "Web application" client from your own Google Cloud project that Atlas
  signs in with (`ATLAS_GOOGLE_CLIENT_ID` / `_SECRET`, [configuration](../architecture/configuration.md)).
  Without it the Plan offers the setup steps instead of a Connect button.
- **Connected account** — the one Google account Atlas reads. Connecting another replaces it.
- **Calendar** — one calendar of that account, as Google lists it, with Google's name
  (your rename wins) and colour.
- **Shown** (`visible`) — Atlas's own toggle for the Plan. A new calendar starts shown if it is
  your main calendar or is ticked in Google Calendar; changing it never touches Google.
- **Atlas calendar** — the calendar Atlas makes in your account and keeps matching the Plan. It is
  never listed or drawn beside your sessions.
- **Sending** — copying sessions there. On only when you turned it on and Google allows it.
- **Event** — one occurrence (recurring events are expanded by Google), timed or all-day.

## Data model

### `google_account`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | int PK | |
| `email` | str, unique | The main calendar's id, which is the account's address |
| `refresh_token` | str | Secret. Never returned by the API; not exported |
| `access_token` | str, nullable | Secret, short-lived; refreshed a minute before `access_expires_at` |
| `access_expires_at` | datetime, nullable | UTC |
| `created_at`, `updated_at` | datetime | UTC |

### `calendar_source`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | int PK | Atlas's id, used on the wire |
| `account_id` | FK → `google_account.id` (CASCADE) | |
| `external_id` | str | Google's calendar id; unique with `account_id` |
| `name`, `color` | str | From Google (`summaryOverride` or `summary`; `backgroundColor`, `#rrggbb`) |
| `primary` | bool | Your main calendar |
| `visible` | bool | Shown on Plan |
| `position` | int | Google's order, main calendar first |
| `created_at`, `updated_at` | datetime | UTC |

### `calendar_push`

One row: sending, for one account. It stays when you disconnect, so the same account goes on with
the same Atlas calendar.

| Column | Type | Notes |
| ------ | ---- | ----- |
| `id` | int PK | |
| `email` | str, unique | The account it belongs to. Another account replaces the row |
| `allowed` | bool | Google granted `calendar.app.created` at the last sign-in |
| `enabled` | bool | The switch |
| `calendar_id` | str, nullable | Google's id of the Atlas calendar, once made |
| `sent_at` | datetime, nullable | UTC, the last push that got through |
| `error` | str, nullable | Why the last push did not |
| `created_at`, `updated_at` | datetime | UTC |

### `calendar_push_event`

| Column | Type | Notes |
| ------ | ---- | ----- |
| `block_id` | int PK | The session. Not a foreign key: the row outlives a deleted session until Google is told |
| `event_id` | str, unique | Google's event id, chosen by Atlas (`atlas` + 24 hex digits) |
| `fingerprint` | str | Start, end, and title Google was last sent; empty means send again |

These two arrived with schema 22, the first two with schema 17. All four are left out of export and import
([migrations](../architecture/migrations.md)).

## Rules and calculations

Pure functions in `src/atlas/domain/calendars.py`; reading in
`src/atlas/services/calendars.py`, sending in `src/atlas/services/calendar_push.py`, HTTP and tokens
in `src/atlas/services/google_api.py`.

- **Consent** (`consent_url`): scope `calendar.readonly`, plus `calendar.app.created` when sessions
  are to be sent (it reaches only calendars Atlas made itself), `access_type=offline` and
  `prompt=consent`, so Google always returns a refresh token and reconnecting repairs a revoked
  grant. A random `state` is kept in memory for 15 minutes and works once.
- **Redirect URI**: `ATLAS_GOOGLE_REDIRECT_URI`, else `/calendars/google/callback` on the
  address the browser used, with `127.0.0.1` spelled `localhost` (Google allows `http://` only
  for `localhost`). Register that exact URI on the client; the setup steps show it.
- **Calendar list** (`parse_calendar_list`): hidden and deleted calendars are left out; the main
  calendar comes first. **Refresh list** (`sync_calendars`) adds new calendars, updates names,
  colours, and order, drops removed ones, and keeps your toggles.
- **Events** (`parse_event`, `calendar_events`): `events.list` with `singleEvents=true` over
  [`start`, `end`) (at most 62 days), every page. Cancelled events and events you declined are
  left out; an untitled event reads "Busy". A timed event keeps its instant (a floating time is
  read in `ATLAS_TZ`). An all-day event spans local midnight to local midnight of its days in
  `ATLAS_TZ`, end exclusive as Google sends it.
- **Every calendar is read**, shown or not, so toggling is instant; the SPA filters by `visible`.
  Answers are cached in memory per calendar and range for 5 minutes (`refresh=true` skips it).
- **Tokens**: the access token is refreshed when it is within a minute of expiring, and once more
  after a 401. If Google refuses the refresh token (`invalid_grant`), events come back empty with
  one error, "Google sign-in has expired or was revoked. Reconnect Google Calendar."
- A calendar Google will not read adds `{calendar_id, message}` to `errors`; the others still
  answer.
- **Unticked permissions**: Google lets you untick each one. Without the first, the sign-in is
  refused and nothing changes; without the second, the account connects and sending stays off, with
  the reason.
- **Disconnect** first takes the sessions still ahead off the Atlas calendar (best effort), then asks Google to revoke the grant (best effort) and deletes the account and its
  calendars.

### Sending sessions

- **What is sent**: planned and completed sessions that ended less than 30 days ago (`KEEP`) or are
  still to come, as timed events titled like their task, "✓ " in front once completed. Cancelled,
  missed ("Didn't happen"), and deleted sessions are taken out. A session that ended longer ago
  stays in Google as it was and is no longer followed.
- **How** (`push_sessions`): compare the sessions with the fingerprints and send only what differs,
  removals first. Nothing in the rest of Atlas calls it, so every way a session or task title changes
  is covered, and a change made while Google cannot be reached waits. `pending` counts these
  differences.
- **When** (`PushWorker`, started with the server): looks every 10 seconds, a local query that asks
  Google nothing when nothing changed. After a failure it waits 20 seconds, then twice as long each
  time up to 15 minutes; a push that gets through elsewhere (a new sign-in, the switch) ends the wait.
- **One way**: every 15 minutes, on starting, and after a sign-in or the switch, the Atlas calendar is
  read back. An event of ours that was moved, renamed, or made recurring in Google is sent again, a
  deleted one is made again, and one no session has is removed (ours carry a private `atlas`
  property). Events you add to that calendar yourself are left alone.
- **No doubles**: the event id is saved before Google is asked. If the answer is lost, the next try
  gets 409 and updates that event instead.
- **The Atlas calendar deleted in Google**: sending turns itself off and says so. Turning it on makes
  a new calendar. A 404 counts as this only if the calendar itself also answers 404 or 410.
- **Off** takes out the sessions still ahead and leaves the past ones and the calendar. On again goes
  on with both.
- **Expired sign-in**: changes wait, and the dialog offers **Sign in again**.
- Run one Atlas per Google account: two copies of the database would each undo the other's events.

## API

Errors: Google not configured → 409 on connect; no account → 409 on sync and sessions; sending
not allowed by Google yet → 409 on turning it on; Google unreachable or
refusing → 502; unknown calendar → 404; a bad range → 400.

| Method | Path | Purpose | Status |
| ------ | ---- | ------- | ------ |
| `GET` | `/calendars` | `{configured, account, redirect_uri, calendars, sessions}`; never any token. `sessions`: `{enabled, allowed, pending, sent_at, error, needs_sign_in}` | implemented |
| `PATCH` | `/calendars/{id}` | Show or hide on Plan (`visible`) | implemented |
| `POST` | `/calendars/sync` | Re-read the calendar list from Google | implemented |
| `GET` | `/calendars/events` | `{start, end, events, errors}` for [`start`, `end`), `refresh` to skip the cache. An event: `{calendar_id, uid, title, start_at, end_at, all_day, location}` | implemented |
| `POST` | `/calendars/google/connect` | `{return_to, send_sessions}` (a path in the app; whether to ask for the Atlas calendar too, always asked while sending is on) → `{url}`, Google's consent page | implemented |
| `GET` | `/calendars/google/callback` | Google comes back here; redirects (303) to `return_to?calendar=connected` or `/quests/plan?calendar=error&reason=…` | implemented |
| `PUT` | `/calendars/google/sessions` | `{enabled}`: send sessions to Google or stop. Answers like `GET /calendars`; Google is told right after | implemented |
| `DELETE` | `/calendars/google` | Disconnect | implemented |

`return_to` must be a path starting with one `/`; anything else becomes `/quests/plan`, so the
callback never sends the browser to another site. In development, Vite forwards
`/calendars/google/callback` page loads to the API instead of serving the SPA.

## Screens

On [Plan](time-blocks.md#screens) (`CalendarPicker.tsx`):

- Events also count as busy when free times are offered, if their calendar is shown. They are read
  again when the tab comes back (the API caches them for 5 minutes). A toggle that cannot be saved
  goes back.
- A row of glass toggle chips: **Atlas sessions**, then each calendar with a colour box (filled
  when shown). Hiding one saves at once (`PATCH`).
- **Calendars** opens the dialog, with the planning hours and Show cancelled sessions on top
  ([time blocks](time-blocks.md#screens)), then Google Calendar:
  - Not configured: the one-time setup (create a Google Cloud project, enable the Google
    Calendar API, set up the consent screen as Personal, or External with yourself as a test user, create a
    Web application client with the shown redirect URI, start Atlas with the two variables).
  - Configured: **Connect Google Calendar** sends you to Google and back. **Also send my sessions to
    Google** is ticked to begin with.
  - Connected: "Connected as …", the **Send my sessions to Google** switch (`SendSessions.tsx`) with
    how it is going (sending, waiting, up to date and when, or what went wrong), a checkbox per calendar, **Refresh list**, **Disconnect**.
- Back from Google, a glass notice says "Google Calendar connected." or why it did not.
- The first time the switch is turned on, Google asks for the permission. The dialog reads the state
  again every 3 seconds while open.
- If sending turned itself off, a line above the calendar says why until dismissed. One that is only
  waiting to reach Google is told in the dialog alone.
- A calendar error shows as a warning line above the tray.

Connect from the computer Atlas runs on (`localhost`): Google only accepts `http://` redirects to
`localhost`. Once connected, the calendars show on every device.

## Tests

- `tests/domain/test_calendars.py` — consent URL, calendar list order and filtering, timed and
  all-day events, cancelled, declined, and untitled events
- `tests/services/test_calendars.py` (fake Google) — sign-in stores the account and mirrors
  calendars; a state works once; no client → refused; a broken calendar reported apart; cache
  and refresh; an expired access token refreshed once; a revoked grant asks to reconnect; sync
  keeps toggles; disconnect forgets everything; range limits
- `tests/services/test_calendar_push.py` (fake Google that keeps events) — every kind of change,
  offline and lost answers, changes made in Google put back, the calendar deleted, off and on,
  old sessions, permission unticked, expired sign-in, disconnect and reconnect, another account,
  the worker's waits
- `tests/api/test_calendars.py` — setup info before configuration, the sign-in round trip and
  redirect, `return_to` never leaves the app, denied and stale sign-ins, toggle, events, sync,
  disconnect
- `web/src/pages/quests/PlanPage.test.tsx` — events drawn and hidden with their calendar, the
  setup steps

## Status

Implemented December 2026 ([decision 0015](../decisions/0015-google-calendar-read-only-oauth.md)).
Sending sessions to an Atlas calendar added 22 December
2026 ([decision 0029](../decisions/0029-sessions-go-one-way-to-google.md)); not yet tried with a real
Google account. `time_block.provider` and `external_event_id` are not used by it.
