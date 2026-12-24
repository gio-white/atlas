# Architecture

The server is one Rust crate, `server/`, with one module per feature (`docs/architecture/overview.md`):

```
cli, web, home, days, port, demo  →  features (habits, quests, screen, …)  →  db, base
```

- A feature's file or folder holds everything about it: rules, queries, the shapes it sends, routes. Do not split a feature over layers, and do not start a second place for something a feature already does.
- `base` and `db` know no feature. A feature uses another through its `pub` functions.
- Rules are plain functions over values (`habits/judge.rs`, `quests/tree.rs`): no `Store`, no clock.
- Handlers get a `Store`: one request, one transaction. A route that talks to something outside uses `outside` and never holds the store while it waits.
- The API and the commands call the same functions.
- The React SPA in `web/` is the only frontend. It talks to the HTTP API only and must not work out streaks, Habits kept, or quest progress itself. The commands are admin only (`init`, `seed`, `serve`, `export`, `import`): capture, setup, and review belong in the SPA.

## Data principles

- **Facts are stored; everything derived is computed on read.** Entries, screen sessions, sleep, sessions (time blocks), quest items, and a habit's rule versions, marks, and freezes are the stored facts. Streaks, Habits kept, quest progress, and pace are computed on read. Never persist derived columns.
- **Screen time is a dedicated fact store.** Sessions live in `screen_session` (optional start/end interval plus duration). Capture dual-writes minutes onto the app's backing entry, so the minutes show in All entries and exports. The screen dashboard and screen-time habits read sessions, not entries.
- **Habits do not read metrics.** A habit is ticked by you (`PUT` / `DELETE /habits/{slug}/days/{day}`) or judged from your data (sleep, screen sessions, planned sessions). Metric values go through `POST /entries`, screen sessions through `POST /screen/sessions`.
- **Slugs are the human key.** Integer ids internally; unique slugs (`pushups`, `reading`) on the wire.
- **Local dates for occurrence, UTC for bookkeeping.** `occurred_on` is a local date (`Day`) in `ATLAS_TZ`. Interval timestamps and `created_at` are UTC (`Instant`).
