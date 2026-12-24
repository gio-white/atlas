# Setup

How to install and run Atlas is in the root [README](../../README.md). This page holds the
project configuration behind it.

## Dependencies and tool configuration

The server's dependencies are declared in `server/Cargo.toml` and pinned in `Cargo.lock`; the `Cargo.toml` at the top makes `cargo` work from anywhere in the repository and sets how it builds, and `.cargo/config.toml` adds `cargo atlas`. It needs Rust 1.88 or later and a C compiler, for the SQLite that is built in.

Frontend dependencies are declared in `web/package.json` and pinned in `web/pnpm-lock.yaml`; Biome is configured in `web/biome.json` (2-space indent, line width 100, single quotes).

Python is only for `tools/`, `tests/`, and `.claude/hooks/`: `pyproject.toml` holds ruff (line length 100, `py312`) and pytest, with no packages to run Atlas.

## Enable the docs gate (once per clone)

```bash
git config core.hooksPath .githooks
```

See [docs-sync](docs-sync.md).
