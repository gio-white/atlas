# 0032 — Rust for hot calculations, and no server cache

Status: accepted; the Rust module is replaced by [0036](0036-the-server-in-rust.md) (2026-12-23; Giorgio asked for Rust "where it can be really good", moved
progressively, with a guideline, and whether a caching layer makes sense).

## Context

A habit's best streak needs every day since its first one, so Habits took longer each year: 180 ms
at three years, nearly all of it Python arithmetic. Opening Home waited for twelve answers. Two
ideas were on the table: Rust, and a cache.

## Decision

- **Rust for calculations that are measured to be slow**, as an optional module called from
  services. Python stays the reference, and tests hold the two together. (Until 0036
  made the whole server Rust.)
- **No cache on the server.** A trial kept whole answers until the database changed or the minute
  turned (many answers depend on the time). Reloading Home at three years went from 288 to 165 ms,
  but only when reopened within the same minute; after a tick or a few minutes away, when speed is
  noticed, every answer is worked out again. That does not pay for the risk of a stale one.
- **The browser keeps the last Home on the device** and opens on it while it reads again: 121 ms
  instead of 563 at three years, whenever Home was already open that day. It
  is the same idea as the views remembered in a tab
  ([frontend](../architecture/frontend.md#remembered-views)).

## Consequences

- The habit rules exist twice. A change to them is made in Python, then in Rust; the comparison
  test fails until both agree.
- Building the Rust engine is one more step after an update. Skipping it costs speed, never
  correctness.
- Nothing derived is stored in the database ([0002](0002-progress-computed-on-read.md)). The
  kept Home is a picture of the last answer, replaced within moments of opening.
