- **2026-12-10 —** `capture-typed` — The Inbox becomes the capture point
  ([capture](../../domain/capture.md), [decision 0017](../../decisions/0017-local-models-for-capture.md)).
  **Tell Atlas** takes anything you type; Atlas cleans it lightly, splits it into items (task,
  note, habit done, value, goal, side quest, ambition, task done), reads English and Italian
  dates and times ("venerdì prossimo alle 15", "tomorrow from 9 to 11"), and suggests up to three
  places from your quests. Notes and habit ticks are filed at once with Undo; every other item
  waits on a review card where each field is one tap from fixed (kind, title, date, times,
  priority, place) before **Approve**. Splitting uses a local model through
  `ATLAS_MODEL_URL` / `ATLAS_MODEL_NAME` (llama.cpp or Ollama, JSON schema output) and falls back
  to built-in rules. New `capture`, `capture_item`, and `note` tables (schema 18), notes in
  export and import, **Unlinked notes** in the Inbox, `/captures`, `/capture-items`, and `/notes`
  endpoints, and `tools/bench_capture.py` to measure speech to text and splitting on the laptop.
  Tests: `tests/domain/test_when.py`, `tests/domain/test_capture.py`,
  `tests/services/test_capture.py`, `tests/api/test_captures.py`, `web/src/lib/capture.test.ts`.
