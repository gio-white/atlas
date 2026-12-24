---
paths:
  - "native/**"
  - "src/atlas/native/**"
  - "src/atlas/domain/habits.py"
  - "src/atlas/services/habit_*.py"
  - "tests/native/**"
---

# Rust engine

`native/` holds the hot calculations in Rust; the guideline is `docs/architecture/native.md`.

- Python is the reference. Change a habit rule in `src/atlas/domain/` first, then in `native/src/`, in the same commit. `tests/native/` must pass with the engine built, not skipped.
- Measure before moving anything to Rust, and try the simple fix first.
- Rust never opens the database, reads the clock, files, or the environment. Plain values in and out.
- After changing `native/`: `cargo fmt --check` and `cargo clippy` in `native/`, then `uv run atlas build-native`, then the Python gates.
