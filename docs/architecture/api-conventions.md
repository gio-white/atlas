# API conventions

Rules every endpoint follows. The endpoint tables live in each feature's doc under **API**;
`tests/test_docs_drift.py` checks that every route in the FastAPI app appears in exactly those
tables and that every documented route exists.

## Status, routers, and errors

Status is `implemented` only when the endpoint is merged with tests. Everything else is `planned`.

Routers parse the request, call a service, and serialize. Create/list bodies use slugs (`metric`, `category`) rather than integer foreign keys; entries are addressed by integer `id`. Quest entities (ambitions, goals, milestones, side quests, chapters, tasks, time blocks) have no slug: their paths and bodies use integer ids (`/goals/{id}`, `ambition_id`), and a task's parent is given as `parent_kind` (`ambition`, `goal`, `milestone`, `chapter`, `side_quest`) plus `parent_id`. `POST /entries` sets `source` to `api`. Service failures map to HTTP status: `NotFoundError` → 404, `AlreadyExistsError` → 409, `ValidationError` → 400. Pydantic request-shape errors remain 422. A number too large for the database is a 400, and a row removed by someone else while it was being changed is a 409. Days and moments in a request (`Day`, `Moment` in `src/atlas/api/days.py`) must fall from 1900 to 2199: a half-typed year such as 0202 is a 422, since working with it would count through centuries of days. For quests the mapping is: an invalid or archived parent → 400, an unknown id → 404, deleting a container that still has children → 409 (`ConflictError`), and completing an item that is not eligible without `override: true` → 409 with the open children listed in the message.

## Query filters

Optional filters the services already support are query parameters: `metric` and `include_automatic` on entries, `include_archived` on habits, `habit` on freezes, `ambition_id` and `include_archived` on goals, `parent_kind` + `parent_id`, `status`, `inbox`, `standalone`, `due_on`, and `include_archived` on tasks, `start` / `end` (UTC datetimes) and `task_id` on time blocks and `/views/plan`, `include_archived` on metrics, screen categories/apps/devices, and library topics/titles, `kind` / `status` / `topic` on library titles, `as_of` on status/progress/views including `/views/week-so-far`, `/views/this-week`, `/screen/view`, `/screen/dashboard`, `/sleep/view`, `/library/dashboard`, `/views/today`, `/views/habits`, and `/views/habits/grid`, `period` on `/screen/dashboard`, `/library/dashboard`, and `/views/habits/grid`, `days` (1–366) on `/sleep/view`, `start` / `end` (local dates, at most 366 days) on `/screen/daily`, and `replace` on import.

## Slugs

Slugs are normalized to lowercase and must match `[a-z0-9]+(?:-[a-z0-9]+)*`. An omitted `name` defaults to the slug with hyphens turned into spaces and title-cased.

## Hosting and tests

There is no authentication; [who may call](#who-may-call) says what is checked instead. The app binds to localhost only (`127.0.0.1`). CORS allows the Vite dev server origins so the SPA on `:5173` can call the API on `:8000`; production is same-origin and does not need CORS. Tests use FastAPI `TestClient` against `create_app(session_factory=...)` with in-memory SQLite; they never start a live server.

**A request's session ends with its answer.** `SessionDep` closes the session before the answer is sent, not after the background tasks. A capture waiting for the one before it used to keep its request's database connection, and about ten of them left none for anything else, so Atlas stopped answering.

**Computed views take turns.** The GET routes that compute an answer (`/views/…`, `/screen/view`, `/screen/dashboard`, `/screen/daily`, `/sleep/view`, `/library/dashboard`) depend on `ComputeTurn` (`src/atlas/api/deps.py`), an asyncio lock, so only one computes at a time. That work is pure Python under the GIL: Home's thirteen requests at once took about 2.5× their summed time side by side and about their summed time taking turns. A request waiting its turn holds no worker thread. Writes, lists, and anything that calls an outside service (Google Calendar, link lookups, speech) never wait on it (`tests/api/test_app.py`).

**Fewer sweeps for unused memory.** At start the server leaves what it loaded out of Python's garbage collector and lets it run less often (`settle_garbage_collector` in `src/atlas/api/app.py`): with Python's defaults, reading a year of rows set off sweep after sweep that found nothing (Habits' week without the [Rust engine](native.md): 185 → 104 ms at 3 years).

## Who may call

`GuardMiddleware` (`src/atlas/api/guard.py`) looks at every request before anything else does ([decision 0033](../decisions/0033-who-may-talk-to-atlas.md)):

- `Host` must be `localhost`, an IP address, a `*.ts.net` name, or a name in `ATLAS_ALLOWED_HOSTS`. Otherwise 403.
- A request other than `GET`, `HEAD`, or `OPTIONS` that carries an `Origin` must come from the address it was sent to, or from the Vite dev server. The scheme is not compared, since `tailscale serve` takes https and passes http on. Without an `Origin`, a `Sec-Fetch-Site` of `cross-site` or `same-site` is refused too. Otherwise 403. Programs send neither header.
- Every answer carries `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, and same-origin resource and opener policies. The SPA's page adds a Content-Security-Policy ([frontend](frontend.md#what-the-page-may-load)).

A `GET` must never change your data: it is not checked for where it comes from.

`/docs` and `/redoc` exist only with `ATLAS_API_DOCS=on`, because they load scripts from a public CDN. `/openapi.json` is always there.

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
| `/export`, `/import` | [cli and port](cli.md#api) |
