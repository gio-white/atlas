# Calendars (Google Calendar, read only)

## Purpose

Plan sessions around the rest of your life. Atlas reads your Google calendars and draws their
events beside your sessions on [Plan](time-blocks.md#screens), one toggle per calendar. It never
writes to Google, and events are not stored in Atlas: they are read when the week is shown.

## Concepts

- **OAuth client** — the "Web application" client from your own Google Cloud project that Atlas
  signs in with (`ATLAS_GOOGLE_CLIENT_ID` / `_SECRET`, [configuration](../architecture/configuration.md)).
  Without it the Plan offers the setup steps instead of a Connect button.
- **Connected account** — the one Google account Atlas reads. Connecting another replaces it.
- **Calendar** — one calendar of that account, as Google lists it, with Google's name
  (your rename wins) and colour.
- **Shown** (`visible`) — Atlas's own toggle for the Plan. A new calendar starts shown if it is
  your main calendar or is ticked in Google Calendar; changing it never touches Google.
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

Both tables arrived with schema 17 and are left out of export and import
([migrations](../architecture/migrations.md)).

## Rules and calculations

Pure functions in `src/atlas/domain/calendars.py`; HTTP in `src/atlas/services/calendars.py`.

- **Consent** (`consent_url`): scope `calendar.readonly`, `access_type=offline` and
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
- **Disconnect** asks Google to revoke the grant (best effort) and deletes the account and its
  calendars.

## API

Errors: Google not configured → 409 on connect; no account → 409 on sync; Google unreachable or
refusing → 502; unknown calendar → 404; a bad range → 400.

| Method | Path | Purpose | Status |
| ------ | ---- | ------- | ------ |
| `GET` | `/calendars` | `{configured, account, redirect_uri, calendars}`; never any token | implemented |
| `PATCH` | `/calendars/{id}` | Show or hide on Plan (`visible`) | implemented |
| `POST` | `/calendars/sync` | Re-read the calendar list from Google | implemented |
| `GET` | `/calendars/events` | `{start, end, events, errors}` for [`start`, `end`), `refresh` to skip the cache. An event: `{calendar_id, uid, title, start_at, end_at, all_day, location}` | implemented |
| `POST` | `/calendars/google/connect` | `{return_to}` (a path in the app) → `{url}`, Google's consent page | implemented |
| `GET` | `/calendars/google/callback` | Google comes back here; redirects (303) to `return_to?calendar=connected` or `/quests/plan?calendar=error&reason=…` | implemented |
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
  - Configured: **Connect Google Calendar** sends you to Google and back.
  - Connected: "Connected as …", a checkbox per calendar, **Refresh list**, **Disconnect**.
- Back from Google, a glass notice says "Google Calendar connected." or why it did not.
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
- `tests/api/test_calendars.py` — setup info before configuration, the sign-in round trip and
  redirect, `return_to` never leaves the app, denied and stale sign-ins, toggle, events, sync,
  disconnect
- `web/src/pages/quests/PlanPage.test.tsx` — events drawn and hidden with their calendar, the
  setup steps

## Status

Implemented December 2026 ([decision 0015](../decisions/0015-google-calendar-read-only-oauth.md)).
Read only: sessions are not written to Google (the `time_block.provider` and
`external_event_id` columns are there for that later).
