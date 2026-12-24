---
paths:
  - "server/**"
---

# Rust conventions

- Write it with the tools in `server/src/base/` and look at a neighbouring feature first: `table!` for a table, `names!` for words that are stored and sent, `Store` for reading and writing, `Error::invalid` and its siblings for refusals, `json` / `created` / `empty` for answers. Sum floats with `sum` and round with `rounded`, so figures do not drift.
- No `unwrap`, `expect`, or indexing that can fail outside tests: a wrong value from a request or the database is an `Error`. `unsafe` is forbidden.
- Time comes from the `Store` or the `Clock` handed in, never from the system clock, so tests can choose the day.
- A new column or table: `db/schema.sql`, `db/tables.rs`, a step in `db/migrations.rs` with a higher `SCHEMA_VERSION`, export and import in `port.rs`, and `docs/architecture/migrations.md`.
- A new dependency needs a reason: say it in the commit.
- Comments say why, or what is not obvious. No comment that repeats the next line.

## Tests

| What | How |
| ---- | --- |
| A rule | Plain values, in the file's `mod tests` or a file beside it (`habits/judged.rs`) |
| A route | A scenario in `server/tests/scenarios/` (`docs/development/testing.md`) |
| An upgrade | A database in `server/tests/upgrades/` |

An answer that changes on purpose changes a scenario: `UPDATE_SCENARIOS=1 cargo test scenarios`, then read the diff. Never update them to make a surprise go away.
