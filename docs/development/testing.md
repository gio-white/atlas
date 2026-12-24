# Testing

What to test in each layer. Python tests live in `tests/<layer>/`; web tests sit next to the
code as `web/src/**/*.test.ts`.

Tests by layer:

| Layer      | How it is tested                                         |
| ---------- | -------------------------------------------------------- |
| `domain`   | Plain lists and dataclasses, no database                 |
| `services` | In-memory SQLite session                                 |
| `api`      | FastAPI `TestClient`, no live server                     |
| `cli`      | Typer's runner where it adds value; prefer service tests |

## Drift checks

Two tests keep docs and code from drifting apart:

- `tests/test_docs_drift.py` — every route in the FastAPI app appears in an API table under
  `docs/`, and every documented route exists.
- `web/src/docs-drift.test.ts` — every route path in `web/src/App.tsx` appears in
  `docs/product/navigation.md`.

The docs gate itself (hook logic) is tested in `tests/test_docs_gate.py`.

## Checks on GitHub

`.github/workflows/checks.yml` runs the gates on every pull request and on `main`: ruff, pytest (with
the Rust engine built), Biome, vitest, and the web build. A third job compares the packages in
`uv.lock` and `web/pnpm-lock.yaml` with the lists of known security problems (`pip-audit`,
`pnpm audit`), also every Monday, since a package can turn out to be unsafe without any change here.

`TestClient` calls itself `testserver`; `tests/conftest.py` allows that name.

To look for requests that crash the server, run it on a throwaway database and let
[Schemathesis](https://schemathesis.readthedocs.io) make thousands of odd ones:

```bash
ATLAS_DB=/tmp/fuzz.db uv run atlas seed
ATLAS_DB=/tmp/fuzz.db uv run atlas serve
uvx schemathesis run http://127.0.0.1:8000/openapi.json --checks not_a_server_error \
  --exclude-path-regex 'google|import|/sync'
```
