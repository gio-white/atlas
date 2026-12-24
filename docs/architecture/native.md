# Rust engine

The slowest calculations in Atlas can run in Rust. It is optional: without it the same answers come
from Python, only later. This page is how it works and the guideline for moving more to it
([decision 0032](../decisions/0032-rust-for-hot-calculations.md)).

## What runs in Rust

| Calculation | Rust | Python twin | 3 years of data |
| ----------- | ---- | ----------- | --------------- |
| A habit's days, periods, streaks, targets, Habits kept, and its part of a challenge | `native/src/habits.rs` | `src/atlas/domain/habits.py`, `domain/challenges.py` (`habit_part`) | Habits week 180 → 30 ms, month 188 → 26 ms, the year calendar 166 → 51 ms |
| What data habits read: nights, screen minutes by day, sessions planned | `native/src/feeds.rs` | `src/atlas/services/habit_data.py` | in the figures above |

Measured on synthetic data, whole answers, before and after. What is left of them is mostly SQLite.

## How it fits

```
api → services → habit_results.py ─┬─ HabitResults        → domain/habits.py      (Python)
                                   └─ NativeHabitResults  → atlas.native.engine() (Rust)
```

- `native/` is one crate, `atlas-native`, built with [PyO3](https://pyo3.rs) into
  `src/atlas/native/atlas_native.abi3.so`, which git ignores.
- `atlas.native.engine()` returns the module, or None when it is not built, was built from other
  sources than the ones here, or `ATLAS_NATIVE=off`. After an update that changes `native/`, an old
  build is ignored rather than trusted: the module carries a fingerprint of its sources.
- A service offers both engines behind the same methods. Screens and challenges never know which
  one answered.
- Python reads the rows and passes them in as SQLite stores them (`services/native_rows.py`), which
  skips turning thousands of them into Python objects. That saves as much as the arithmetic.
- Python passes local midnights in as instants, so Rust needs no time-zone data.

## Build it

```bash
sudo dnf install cargo          # once (Fedora); other systems: https://rustup.rs
uv run atlas build-native       # about a minute the first time, then again after an update
```

`atlas serve` says at start whether the Rust engine is on, and what to run when it is not.

## Moving more to Rust

Do it one calculation at a time, in this order.

1. **Measure first**, with a few years of data. Move it only if Python arithmetic, not SQLite, the
   network, or the browser, takes most of an answer that people wait for, and it takes more than
   about 20 ms.
2. **Try the simple fix first**: read fewer days, work something out once, let SQL add it up. Those
   help everyone, built or not.
3. **Move a whole calculation**, from rows to figures. Crossing between Python and Rust for each day
   costs more than it saves.
4. **Keep Python as the reference.** The rule changes in Python first, with its test and its doc;
   then Rust follows. Never add a rule to Rust alone.
5. **Compare them** in `tests/native/`: made-up worlds with every case (rule changes, freezes,
   missing data, the nights the clocks change), asked every question, answered the same to the last
   digit.
6. Put the before and after in the table above.

Rules for the crate:

- **Rust never opens the database.** Two copies of SQLite in one process can break each other's file
  locks and damage the file. Python reads; Rust gets plain values.
- Plain values in and out: numbers, text, tuples. No callbacks into Python, no wall clock, no
  environment, no files.
- `unsafe` is forbidden, and new dependencies need a reason: PyO3 is the only one.
- `cargo clippy` and `cargo fmt --check` pass before a commit that changes `native/`.

### Next candidates

| Calculation | Now (3 years) | Verdict |
| ----------- | ------------- | ------- |
| Screen time's month: sessions cut at each hour, trends, insights (`screen_dashboard_math`) | ~13 ms | Next, if it grows. The cutting is already in `feeds.rs` |
| Sleep's week and month (`sleep_week_math`) | ~9 ms | Only together with Screen time |
| Quest tree: progress, shares, next action (`QuestIndex`) | 8–15 ms | Later. It grows with your goals, not with time, and its rules still change often |
| Export and import, lists, settings | — | No: SQLite and JSON |
| Drawing, scrolling, animations | — | No: the browser |
| The whole server in Rust | — | Not now: every rule written twice, or once more from zero, for the few milliseconds left |

## Tests

- `tests/native/test_engines_agree.py` — both engines over 24 made-up worlds. Skipped, and says so,
  when the engine is not built: build it before running the suite if you change habits.
- `tests/native/test_loader.py` — choosing the engine: older build, switched off, not built.
