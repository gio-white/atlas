---
name: fix-checks
description: >-
  Apply Clippy, rustfmt, cargo test, ruff, Biome, pytest, and pnpm build failures in the same cycle.
  Auto-fixable suggestions are applied; remaining diagnostics are inspected
  and edited for codebase coherence. Use when a check fails, reports FIXABLE
  or [*], would reformat files, or when the user mentions clippy, ruff, biome, lint,
  format drift, or leaving a known failure.
---

# Fix checks

A check finding is work. Do not report it and continue. Do not `#[allow]`, `# noqa`, disable a rule, or skip hooks to get a green run.

## Commands

```bash
cargo clippy --fix --allow-dirty --all-targets; cargo fmt
cargo clippy --all-targets -- -D warnings && cargo test
uv run ruff check --fix && uv run ruff format
uv run ruff check && uv run ruff format --check
uv run pytest
cd web && pnpm format && pnpm lint && pnpm test && pnpm build
```

Never bare `ruff` / `pytest` / `npm`.

## Auto-fixable

If the tool marks the finding (`[*]`, `FIXABLE`, `--fix`, Biome `--write`), apply that suggestion, then re-run the **same** check.

Typical: unused imports, needless borrows, format drift (`cargo fmt`, `ruff format`, `pnpm format`).

## Not auto-fixable

Inspect the diagnostic against nearby code and fix it the same way the rest of the tree would:

| Finding | What to do |
| ------- | ---------- |
| A scenario's answer changed | If you meant it, `UPDATE_SCENARIOS=1 cargo test scenarios` and read the diff. If not, fix the code. |
| Test failure | Change the code or the assertion so both match intended behavior. |
| Type / Biome lint | Edit to the existing pattern (explicit keys, no assign-in-expression). |

## Done

The cycle ends only when the gates that failed are green. See `.claude/rules/checks.md` and `.claude/rules/tooling.md`.
