# Atlas

Personal life-tracking backend. Records what you did, layers habits on top of that record, plans what you want to achieve as quests, and computes all progress on read.

This README is how to install and run it. The data model, layering, derived computations, API, CLI, web surface, and configuration live in the docs knowledge base: start at [docs/README.md](docs/README.md).

## Requirements

- Python 3.12+
- [uv](https://docs.astral.sh/uv/)
- Node.js 20+ (only when working on the web UI)
- Rust (optional): makes habits faster, see below

## Install

```bash
uv sync
```

That creates the virtualenv, installs runtime and dev dependencies from `uv.lock`, and exposes the `atlas` CLI.

Optional, for speed: build the [Rust engine](docs/architecture/native.md). Without it everything works, only slower after years of data. Run the second line again after each update.

```bash
sudo dnf install cargo
uv run atlas build-native
```

Optional environment variables, documented under [configuration](docs/architecture/configuration.md):

- `ATLAS_DB` — SQLite file (default `~/.local/share/atlas/atlas.db`)
- `ATLAS_TZ` — IANA timezone used to resolve "today" (default: the system zone)

## CLI

Every command goes through `uv run`. The schema is created on first use; `init` is the explicit version of that.

```bash
uv run atlas init
uv run atlas seed
```

`seed` loads a demo dataset dated relative to today so the web UI has something to show. It refuses if the database already has data; pass `--replace` to wipe user data and load it again. `--on YYYY-MM-DD` pins the "today" the demo is built around.

Back up and restore:

```bash
uv run atlas export > atlas-backup.json
```

```bash
uv run atlas import atlas-backup.json --replace
```

That is the whole CLI (`uv run atlas --help`). Capture, definition, correction, and review all live in the web UI.

## API and web UI

The HTTP API is the only consumer path for the web UI. It binds to localhost only (`127.0.0.1`); there is no authentication. `atlas serve` runs that API and, after `web/` is built, the React SPA from `web/dist`. The SPA is the only frontend.

```bash
uv run atlas serve
```

Equivalent: `uv run uvicorn atlas.api.app:app --reload --host 127.0.0.1` or `uv run python -m atlas.api`. With `ATLAS_API_DOCS=on` the OpenAPI UI is at <http://127.0.0.1:8000/docs>. During UI development the Vite app on port 5173 is allowed by CORS; see [frontend](docs/architecture/frontend.md).

```bash
curl -s http://127.0.0.1:8000/views/habits
curl -s -X POST http://127.0.0.1:8000/entries \
  -H 'content-type: application/json' \
  -d '{"metric":"pushups","value":40}'
```

Endpoints are listed in each feature's doc under [docs/domain/](docs/domain/); shared rules are in [API conventions](docs/architecture/api-conventions.md).

UI development (Vite on port 5173, proxies API paths to `:8000`):

```bash
uv run atlas serve
cd web && pnpm install && pnpm dev
```

Open <http://127.0.0.1:5173>. After `cd web && pnpm build`, `atlas serve` also serves `web/dist` on `:8000`.

## Develop

```bash
uv run ruff check
uv run ruff format --check
uv run pytest
cd web && pnpm lint && pnpm test && pnpm build
```

Python gates (`ruff check`, `ruff format --check`, `pytest`) must pass before a commit. When `web/` changes, `pnpm lint`, `pnpm test`, and `pnpm build` must pass too. A check finding is work in the same cycle: apply auto-fixes, then inspect what the fixer cannot touch. See [docs/architecture/overview.md](docs/architecture/overview.md) for layering rules and [docs/domain/](docs/domain/) for how streaks, adherence, and quest progress are defined.

Docs change in the same commit as code. A commit that stages `src/` or `web/src/` without `docs/` is blocked unless its message has the line `Docs-Reviewed: no change needed` ([docs-sync](docs/development/docs-sync.md)). Enable the git hook once per clone:

```bash
git config core.hooksPath .githooks
```
