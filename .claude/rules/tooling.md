# Tooling

- Server (`server/`): Rust with cargo. `cargo atlas serve` builds and runs it.
- Web (`web/`): pnpm and Biome only. See `.claude/rules/frontend.md`. Never `npm` / `yarn` / ESLint / Prettier.
- Python (`tools/`, `tests/`, `.claude/hooks/`): Python 3.12 through `uv`. Never `pip`, never bare `python` / `pytest` / `ruff`. Type hints on functions, ruff at line length 100.

## Gates before a commit

| When these change | All must pass |
| ----------------- | ------------- |
| `server/` | `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` |
| `web/` | `pnpm lint`, `pnpm test`, `pnpm build` in `web/` |
| Python, `.claude/hooks/`, or `docs/README.md` | `uv run ruff check`, `uv run ruff format --check`, `uv run pytest` |

A finding is work: see `.claude/rules/checks.md`. Do not commit with a known failure.

## Enforced

`.claude/settings.json` runs `.claude/hooks/enforce_toolchain.py` before every Bash call and denies any command that runs `pip`, `pip3`, `pipx`, a bare `python` / `python3` (including `.venv/bin/python`), `pytest`, `ruff`, `poetry`, `pipenv`, `conda`, `virtualenv`, `uv pip`, or `pip` inside `uv run` — and on the web side `npm`, `npx`, `yarn`, `bun`, `bunx`. It reads chained commands, `VAR=x` and `sudo` prefixes, `bash -c` strings, and skips heredoc bodies and quoted text. Plain `deny` permission rules back it up. The gate commands are pre-approved. Tests: `tests/test_toolchain_hook.py`.
