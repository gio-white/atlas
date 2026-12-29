# Architecture overview

How Atlas is built: its parts, what each module owns, the rules between them, and where derived
values come from. Feature behaviour lives in [domain/](../domain/).

## The parts

```mermaid
flowchart LR
  SPA[React app in web/] -->|HTTP JSON| Server
  subgraph Server[one Rust program, server/]
    Web[web: requests in, answers out] --> Features[one module per feature]
    CLI[cli: admin commands] --> Features
    Features --> Base[base and db: tools and tables]
  end
  Server --> DB[(one SQLite file)]
  Server -.-> Models[local speech and language models]
  Server -.-> Google[Google Calendar]
  Claude[Claude Code] -->|MCP| Server
```

Atlas is one program, `atlas`, written in Rust ([decision 0036](../decisions/0036-the-server-in-rust.md)).
It answers the API, sends the built web app, and has the [admin commands](cli.md). `web/` talks to it
over HTTP only. Python is left for `tools/` (the speech server and a benchmark) and the repository's
hooks; none of it is needed to run Atlas.

## Modules

All in `server/src/`. A feature is one file, or a folder when it has parts, and holds everything
about itself: its rules, what it reads and writes, the shapes it sends, and its routes. To change how
something works, open the file with its name.

| Module | Holds |
| ------ | ----- |
| `trackers.rs` | Metrics, entries, the journal |
| `habits/` | `judge.rs` how a day, a period, and a streak are judged; `readings.rs` what data habits read; `views.rs` the screens; `mod.rs` habits, rules, marks, freezes, notes, and the routes |
| `quests/` | `tree.rs` progress and shares; `item.rs` one item of any kind; `outline.rs` the screens; `sessions.rs` planned time; `pinned.rs` goals on Home; `supports.rs` habits linked to items; `mod.rs` the routes |
| `challenges/` | Challenges, and the catalog they are joined from |
| `sleep.rs`, `screen/` | Nights; apps, sessions, caps, and the dashboard |
| `phone/`, `health.rs`, `health/` | What your iPhone sends, and your past from a Health file; daily figures and workouts, and the Health page |
| `prism/` | Areas of life, what counts toward them, seasons, scores, and energy |
| `library/` | Titles and topics, and reading a pasted link |
| `captures/`, `notes.rs` | From speech or text to items: rules, the local models, the Inbox; notes |
| `calendars/` | Google Calendar: signing in, reading events, sending sessions |
| `claude/` | What [Claude](../domain/claude.md) can do: its tools, which ask the other features' routes, and what it changed |
| `days.rs`, `home.rs` | This week, the calendar's days, and Home: they put the features' figures together |
| `port.rs`, `demo.rs`, `demo/` | Export and import; the demo data, and a year of it |
| `db/` | The tables (`schema.sql`, `tables.rs`, `names.rs`) and [upgrades](migrations.md) |
| `base/` | What every feature is written with: days and instants, rows, reading a request, errors, JSON |
| `web/` | HTTP: finding the route, [who may call](api-conventions.md#who-may-call), the web app's files |
| `app.rs`, `settings.rs`, `cli.rs` | The running app, its [configuration](configuration.md), the commands |

## Rules between them

- `base` and `db` know no feature. A feature may use another through its `pub` functions, such as
  Home asking Habits for its day.
- Rules are plain functions over values (`habits/judge.rs`, `quests/tree.rs`): they never open the
  database or look at the clock, so they are tested without either.
- The API and the commands call the same functions, so they cannot disagree.
- `web/` never works out streaks, Habits kept, or quest progress: it shows what the API says.
- `unsafe` is forbidden in the crate.

## One request

`web/mod.rs` checks who is asking, finds the route, and calls its function with a `Store`: the
database inside one transaction, the time zone, and the clock. When the function gives an answer, all
of its writes are kept; when it gives an error, none are.

```rust
get("/habits/{slug}", |store, ask| json(&shown(store, &habit(store, ask)?)?)),
```

Requests take turns with the database. An answer takes milliseconds, and turns mean two requests can
never see each other half done. A route that also asks something outside (Google, a model, a web page)
is written with `outside` and opens the store only around its own reads and writes, so nobody waits
for the network.

`table!` (`base/store.rs`) turns a struct into a table's rows, and `names!` (`base/names.rs`) an enum
into the words stored and sent. A new column is a line in `schema.sql`, one in `tables.rs`, and an
upgrade step.

Three threads work beside the requests: one files captures, one wakes the models when you start
speaking, and one sends sessions to Google.

## Derived computations

Nothing in this section is stored. Every definition below is worked out from stored facts (entries, screen sessions, sleep, sessions, a habit's rules, marks, and freezes, or library titles) plus configuration and an explicit `as_of` date, so results are reproducible and testable without a database.

The definitions live with each feature:

- Period bucketing and rollup: [trackers and entries](../domain/trackers-and-entries.md#rules-and-calculations)
- Habit day results, periods, streaks, Kept last 4 weeks, Habits kept: [habits](../domain/habits.md#rules-and-calculations)
- Quest progress, completion eligibility, chapter state, next action: [quests](../domain/quests.md#rules-and-calculations)
- Planned effort and unconfirmed sessions: [time blocks](../domain/time-blocks.md#rules-and-calculations)
- Library dashboard: [library](../domain/library.md#rules-and-calculations)
- Sleep week: [sleep](../domain/sleep.md#rules-and-calculations)
- Screen dashboard: [screen time](../domain/screen-time.md#rules-and-calculations)
- Area scores, the index, and energy: [Prism](../domain/prism.md#rules-and-calculations)

Computed on read does not mean read everything: a view loads only the facts a result can depend on (the days of a window, the periods a budget judges) and must answer exactly as over every stored fact. A year of history should cost a view no more than a month does. Examples: [screen time](../domain/screen-time.md#reading-only-what-counts), [sleep](../domain/sleep.md#rules-and-calculations).
