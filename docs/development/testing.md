# Testing

The server's tests run with `cargo test`, the web app's sit next to the code as
`web/src/**/*.test.ts` and run with `pnpm test`, and the hooks' and the speech server's are in
`tests/` and run with `uv run pytest`.

| What | How it is tested |
| ---- | ---------------- |
| Rules (a habit's day, reading "tomorrow at 5", a page's title) | Plain values in and out, beside the code or in a file next to it (`habits/judged.rs`) |
| Everything a request does | Scenarios |
| Upgrades | `server/tests/upgrades/`: databases of eight earlier versions as SQL, and what each holds afterwards |
| Talking to Google | A small stand-in that can lose answers and be edited (`calendars/push/tests.rs`) |

## Scenarios

`server/tests/scenarios/*.jsonl` are whole conversations: each line is a request, when it was sent,
and what came back. `server/src/scenarios.rs` plays them against an empty database, or the demo data
of 24 December 2026, and names the first field that differs. There are about 2,300 requests, odd ones
included. The first set was written with the answers of the Python server that came before
([decision 0036](../decisions/0036-the-server-in-rust.md)), so they hold what Atlas has always said.

When an answer is meant to change, write the new ones and read the diff before committing it:

```bash
UPDATE_SCENARIOS=1 cargo test scenarios
git diff --stat server/tests/scenarios
```

For a new feature, add a file and its name at the end of `scenarios.rs`: a first line `{"scenario": "...", "demo": false}`, then lines with
`at`, `ask` (`"POST /habits"`), `body`, and a guess for `status` and `answer` (`{}`); the same command
fills them in.

## Drift checks

Two tests keep docs and code from drifting apart:

- `server/src/drift.rs` — every route of the server appears in an API table under
  `docs/`, and every documented route exists.
- `web/src/docs-drift.test.ts` — every route path in `web/src/App.tsx` appears in
  `docs/product/navigation.md`.

The docs gate itself (hook logic) is tested in `tests/test_docs_gate.py`.

## Checks on GitHub

`.github/workflows/checks.yml` runs the gates on every pull request and on `main`: rustfmt,
Clippy, and the server's tests; ruff and pytest; Biome, vitest, and the web build. Another job compares
the packages in `Cargo.lock` and `web/pnpm-lock.yaml` with the lists of known security problems
(`cargo audit`, `pnpm audit`), also every Monday, since a package can turn out to be unsafe without any change here.

To look for requests that crash the server by hand, use a throwaway database:

```bash
ATLAS_DB=/tmp/try.db cargo atlas seed
ATLAS_DB=/tmp/try.db ATLAS_PORT=8001 cargo atlas serve
```
