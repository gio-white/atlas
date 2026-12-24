# 0036 — The server in Rust

Status: accepted (2026-12-24; Giorgio asked for "the full rewrite of the server in Rust", with the
data, the speed, and the functions checked to be the same, and the code made clearer on the way).
Replaces the Rust engine beside a Python server ([0032](0032-rust-for-hot-calculations.md)); the
rest of 0032 (no cache on the server, Home kept in the browser) stands.

## Context

The server was Python (FastAPI, SQLModel), with the habit rules written a second time in Rust for
speed. That was two languages for one set of rules, a build step that was easy to forget, and about
100 MB of memory for an app one person uses.

## Decision

- **One Rust program is the whole server**: the API, the web app's files, the commands, the
  upgrades of older databases, and the background work.
- **The same answers.** The API, the database, and the export file did not change. Before the
  Python server was removed, both were asked the same things and compared to the last digit: every
  test request, about 10,000 random ones, every screen over three years of data, whole and damaged
  imports, and databases from nine earlier versions. A sample of them stays as tests
  ([testing](../development/testing.md)).
- **A module per feature**, with its rules, queries, and routes together
  ([overview](../architecture/overview.md)). The four Python layers spread every feature over four
  to eight files.
- **Speech to text stays where it is.** All but 3 ms of the 0.4 s it takes for a short sentence is
  spent in a model runtime that is compiled already ([performance](../architecture/performance.md#speech)).

## What changed on purpose

- The interactive API pages, `/openapi.json`, and `ATLAS_API_DOCS` are gone. The routes are in the
  docs, and a test keeps them there.
- Cross-origin answers for the Vite server are gone: it passes requests on, so it never needed them.
- A request that cannot be read names its first problem, not all of them.
- Times are sent with `Z` at the end instead of `+00:00`.
- An import that adds to what is there keeps what the file does not mention (a rating, say) instead
  of clearing it, and refuses values of the wrong type instead of storing them.

## Consequences

- Running Atlas needs Rust instead of uv: `cargo atlas serve`. The first build takes some minutes,
  the ones after an update seconds.
- The habit rules exist once.
- Changing the server means writing Rust. The compiler finds most of what tests had to.
