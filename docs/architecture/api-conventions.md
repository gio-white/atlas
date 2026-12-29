# API conventions

Rules every endpoint follows. The endpoint tables live in each feature's doc under **API**;
a test (`server/src/drift.rs`) checks that every route of the server appears in exactly those
tables and that every documented route exists.

## Status and errors

Status is `implemented` only when the endpoint is merged with tests. Everything else is `planned`.

Create/list bodies use slugs (`metric`, `category`) rather than integer foreign keys; entries are addressed by integer `id`. Quest entities (ambitions, goals, milestones, side quests, chapters, tasks, time blocks) have no slug: their paths and bodies use integer ids (`/goals/{id}`, `ambition_id`), and a task's parent is given as `parent_kind` (`ambition`, `goal`, `milestone`, `chapter`, `side_quest`) plus `parent_id`. `POST /entries` sets `source` to `api`. Failures (`Error` in `server/src/base/error.rs`) map to HTTP status: `NotFound` → 404, `Conflict` → 409, `Invalid` → 400, `Upstream` (another service failed) → 502. A request that cannot be read is a 422 whose `detail` is a list with its first problem: where (`loc`) and what (`msg`). A row removed by someone else while it was being changed is a 409. Moments are sent in UTC with a `Z`. Days and moments in a request must fall from 1900 to 2199: a half-typed year such as 0202 is a 422, since working with it would count through centuries of days. For quests the mapping is: an invalid or archived parent → 400, an unknown id → 404, deleting a container that still has children → 409, and completing an item that is not eligible without `override: true` → 409 with the open children listed in the message.

## Query filters

Optional filters are query parameters: `metric` and `include_automatic` on entries, `include_archived` on habits, `habit` on freezes, `ambition_id` and `include_archived` on goals, `parent_kind` + `parent_id`, `status`, `inbox`, `standalone`, `due_on`, and `include_archived` on tasks, `start` / `end` (UTC datetimes) and `task_id` on time blocks and `/views/plan`, `include_archived` on metrics, screen categories/apps/devices, and library topics/titles, `kind` / `status` / `topic` on library titles, `as_of` on status/progress/views including `/views/week-so-far`, `/views/this-week`, `/screen/view`, `/screen/dashboard`, `/sleep/view`, `/library/dashboard`, `/views/today` and `/views/habits`, `period` on `/screen/dashboard` and `/library/dashboard`, `days` (1–366) on `/sleep/view`, `start` / `end` (local dates, at most 366 days) on `/screen/daily`, and `replace` on import.

## Slugs

Slugs are normalized to lowercase and must match `[a-z0-9]+(?:-[a-z0-9]+)*`. An omitted `name` defaults to the slug with hyphens turned into spaces and title-cased.

## Hosting

There is no authentication; [who may call](#who-may-call) says what is checked instead. The app binds to localhost only (`127.0.0.1`). In development, the Vite server passes the SPA's requests on to it.

Requests take turns with the database, one transaction each: an answer is worked out in milliseconds. Anything that waits for an outside service (Google Calendar, link lookups, the models) waits without holding it ([one request](overview.md#one-request)).

## Who may call

`server/src/web/guard.rs` looks at every request before anything else does ([decision 0033](../decisions/0033-who-may-talk-to-atlas.md)):

- `Host` must be `localhost`, an IP address, a `*.ts.net` name, or a name in `ATLAS_ALLOWED_HOSTS`. Otherwise 403.
- A request other than `GET`, `HEAD`, or `OPTIONS` that carries an `Origin` must come from the address it was sent to, or from the Vite dev server. The scheme is not compared, since `tailscale serve` takes https and passes http on. Without an `Origin`, a `Sec-Fetch-Site` of `cross-site` or `same-site` is refused too. Otherwise 403. Programs send neither header.
- Claude's tools at `/mcp` answer only a request made on this computer: `Host` is `localhost` or a loopback address, and nothing passed the request on (no `Forwarded`, `X-Forwarded-For`, `X-Forwarded-Host`, or `Tailscale-User-Login`). Otherwise 403.
- Every answer carries `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, and same-origin resource and opener policies. The SPA's page adds a Content-Security-Policy ([frontend](frontend.md#what-the-page-may-load)).

A `GET` must never change your data: it is not checked for where it comes from.

## Done once

A write may carry `x-atlas-once`, a name of up to 64 characters made up by the sender
(`server/src/web/once.rs`). The first successful answer to a name, on the same method and path, is
remembered and given again to a repeat, without doing the work twice; a repeat that arrives while the first is
still under way waits for it. A refused write is not remembered. The last 256 names are kept in memory, so
restarting Atlas forgets them. The web app sends one with every change it may have to
[send again](offline.md#what-you-can-change).

## Endpoint index

| Prefix | Doc |
| ------ | --- |
| `/entries`, `/metrics` | [trackers and entries](../domain/trackers-and-entries.md#api) |
| `/habits`, `/freezes`, `/views/habits/day`, `/views/habits/week`, `/views/habit/{slug}` | [habits](../domain/habits.md#api) |
| `/ambitions`, `/goals`, `/milestones`, `/side-quests`, `/chapters`, `/tasks`, `/views/quest-map`, `/views/pinned-goals`, `/views/main-quests`, `/views/ambitions`, `/views/goals`, `/views/side-quests`, `/views/inbox` | [quests](../domain/quests.md#api) |
| `/time-blocks`, `/views/today`, `/views/plan` | [time blocks](../domain/time-blocks.md#api) |
| `/views/week-so-far` | [home](../domain/home.md#api) |
| `/views/this-week` | [this week](../domain/this-week.md#api) |
| `/screen` | [screen time](../domain/screen-time.md#api) |
| `/sleep` | [sleep](../domain/sleep.md#api) |
| `/journal` | [journal](../domain/journal.md#api) |
| `/library` | [library](../domain/library.md#api) |
| `/claude`; Claude's tools at `/mcp` | [Claude](../domain/claude.md#api) |
| `/export`, `/import` | [cli and port](cli.md#api) |
