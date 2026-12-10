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
- **2026-12-10 —** `capture-voice` — Voice capture on the PC ([capture](../../domain/capture.md)).
  **Speak** in the header, on every page: tap to record (level meter, timer, Enter sends, Esc
  cancels), and a floating panel follows it to "Got it: 2 to review · 1 filed." with **Review in
  Inbox**. The browser turns the recording into 16 kHz WAV; the local speech server
  (`ATLAS_SPEECH_URL`, `tools/speech_server.py` with Parakeet) turns it into text, then it is
  split like typed text and the audio is dropped. When the server is down the recording is kept
  in the Inbox as a voice memo with **Convert now**, **Type it instead**, and **Discard**
  (**Convert all** for several). New `POST /captures/voice`, `POST /captures/convert-waiting`,
  `GET /captures/{id}/audio`; `capture` gains `audio_bytes`, `audio_type`, `audio_seconds`.
  Tests: `tests/services/test_capture_voice.py`, `tests/api/test_captures.py`,
  `web/src/lib/voice.test.ts`, `web/src/components/capture/VoiceButton.test.tsx`.
