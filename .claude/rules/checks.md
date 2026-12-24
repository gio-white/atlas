# Check findings are work

A diagnostic from rustc, Clippy, `cargo test`, ruff, Biome, pytest, or `pnpm build` is a defect in this cycle, not a note for later. Do not leave a known failure, skip it with `--no-verify`, or paste the output and move on.

## Apply the suggestion when it is the fix

If the tool can fix the finding itself (`cargo fmt`, `cargo clippy --fix`, `ruff check --fix`, `pnpm format`), apply that fix. Then re-run the same check.

```bash
# ❌ BAD — report format drift and continue
cargo fmt --check
# "Diff in server/src/habits/mod.rs"

# ✅ GOOD — apply, then prove it is clean
cargo fmt && cargo fmt --check
```

## Inspect what the fixer cannot touch

Logic, type errors, and failing tests need a real edit that matches the surrounding code. Do not add `#[allow(...)]`, `# noqa`, or a Biome ignore to get a green run, and do not rewrite a scenario's stored answers to hide a change you did not mean.

```rust
// ❌ BAD — silence it
#[allow(clippy::too_many_arguments)]
fn session(&mut self, task: i64, start: Instant, end: Instant, /* … */) {}

// ✅ GOOD — give the values a name
fn session(&mut self, session: NewSession) {}
```

Re-run the failing check after the edit. The cycle is done only when the gate is green.
