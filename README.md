# Atlas

Personal life tracker for one person, on your own computer. It records what you did, layers habits on top of that record, plans what you want to achieve as quests, and works out all progress when you look.

On a phone, open Atlas's `https` address and add it to the Home Screen; it then also [opens without the computer](docs/architecture/offline.md).

This README is how to install and run it. How it is built, every feature, the API, and configuration live in the docs: start at [docs/README.md](docs/README.md).

## Requirements

- Rust 1.88 or later with a C compiler (Fedora: `sudo dnf install cargo`)
- Node.js 20+ and pnpm, to build the web app
- [uv](https://docs.astral.sh/uv/), only for the local speech server and for changing Atlas

## Run

```bash
cd web && pnpm install && pnpm build && cd ..
cargo atlas serve
```

Open <http://127.0.0.1:8000>. The first `cargo atlas` builds the server, which takes some minutes; after an update it takes seconds. The database is created on first use, and brought up to date after an update; a copy of it as it was stays beside it ([going back](docs/architecture/migrations.md#schema-management)).

After an update, run the same two lines again.

Optional environment variables, documented under [configuration](docs/architecture/configuration.md):

- `ATLAS_DB` — SQLite file (default `~/.local/share/atlas/atlas.db`)
- `ATLAS_TZ` — IANA timezone used to resolve "today" (default: the system zone)
- `ATLAS_PORT` — default 8000

## Commands

```bash
cargo atlas seed                                # demo data, to look around
cargo atlas export > atlas-backup.json          # back up
cargo atlas import atlas-backup.json --replace  # restore
```

`seed` loads a demo dataset dated relative to today. It refuses if the database already has data; pass `--replace` to wipe user data and load it again. `--on YYYY-MM-DD` pins the "today" the demo is built around. `cargo atlas help` lists everything. Capture, setup, correction, and review all live in the web app.

## Claude

With Atlas running, let Claude Code on the same computer read and update it ([what it can do](docs/domain/claude.md)):

```bash
claude mcp add --transport http --scope user atlas http://127.0.0.1:8000/mcp
```

## API

The web app is the only frontend, and talks to the HTTP API. It binds to localhost only (`127.0.0.1`); there is no login ([who may call](docs/architecture/api-conventions.md#who-may-call)).

```bash
curl -s http://127.0.0.1:8000/views/habits/day
curl -s -X POST http://127.0.0.1:8000/entries \
  -H 'content-type: application/json' \
  -d '{"metric":"pushups","value":40}'
```

Endpoints are listed in each feature's doc under [docs/domain/](docs/domain/); shared rules are in [API conventions](docs/architecture/api-conventions.md).

## Develop

The web app with instant reload (Vite on port 5173, passing API calls to `:8000`):

```bash
cargo atlas serve
cd web && pnpm install && pnpm dev
```

Checks, which must pass before a commit ([workflow](docs/development/workflow.md)):

```bash
cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
cd web && pnpm lint && pnpm test && pnpm build
uv run ruff check && uv run ruff format --check && uv run pytest
```

Docs change in the same commit as code. A commit that stages `server/src/` or `web/src/` without `docs/` is blocked unless its message has the line `Docs-Reviewed: no change needed` ([docs-sync](docs/development/docs-sync.md)). Enable the git hook once per clone:

```bash
git config core.hooksPath .githooks
```
