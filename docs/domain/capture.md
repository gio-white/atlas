# Capture

## Purpose

Get things out of your head in your own words and let Atlas sort them. You say (the **Speak**
button in the header, on every page) or type anything into the Inbox: tasks, ideas, what you did today, new goals. Atlas cleans the
text lightly, splits it into items, guesses each item's kind, dates, and place, and shows them
for review. Notes and habit ticks are filed at once with an undo; everything else waits for one
tap. Speech to text and the parser run on your own machine: a local speech server (Parakeet) and a
small local language model when one is set, otherwise built-in rules. Nothing is sent to a cloud
service
([decision 0017](../decisions/0017-local-models-for-capture.md)).

Design brief: the [voice capture design](https://claude.ai/artifact/RtiZTEt68MG6z9UiRhAWAX)
(decisions of 2026-12-09). The phone and replacing Note for today come in later phases (see
Status).

## Concepts

- **Capture**: one thing you typed or said, stored as it came in (`transcript_raw`) and lightly
  cleaned (`transcript_clean`). It is split into items once, and again if you fix the text.
- **Voice capture**: a capture that starts as a recording. The browser records it, turns it into
  16 kHz mono WAV, and sends it; the speech server turns it into text and the recording is
  dropped. When the speech server is not set up or not answering, the recording is **kept**
  (a voice memo in the Inbox) until you convert it, type it instead, or discard it.
- **Item**: one proposed thing a capture became. Kinds: **task**, **note**, **habit tick**
  ("Habit done", on a habit you tick), **metric value** ("Value", on one of your own metrics),
  **goal**, **side quest**, **ambition**, and **complete task** ("Task done", on an open task).
- **Place**: where a task, note, or goal goes. Tasks go under an ambition, goal, milestone,
  chapter, or side quest; notes also on a task or habit; a goal under an ambition. No place
  means the Inbox (a task) or Unlinked notes (a note).
- **Candidates**: up to three places Atlas suggests, best first. The best is chosen by default.
- **Note**: a thought you keep, linked to at most one item or unlinked. Notes are stored facts
  (`note` table) and come from capture or `POST /notes`.
- **Correction**: a field you changed on an item before approving it. Corrections are how
  accuracy is measured while every item is still reviewed.

## Data model

Since schema 18 ([migrations](../architecture/migrations.md)).

### `capture`

| Field | Type | Notes |
| ----- | ---- | ----- |
| `id` | int | primary key |
| `source` | enum | `text` or `voice` |
| `status` | enum | `recorded`, `transcribing`, `parsing`, `ready`, `failed`: where it is in the pipeline |
| `transcript_raw` | str | what came in |
| `transcript_clean` | str \| None | after the light cleanup |
| `language` | str \| None | spoken language, when the speech server reports it |
| `parser` | str \| None | `rules`, `rules (<why the model failed>)`, or `<model> (<seconds> s)` |
| `error` | str \| None | why it failed, or why a recording is kept |
| `audio_bytes` | bytes \| None | a voice capture's recording, only until it is turned into text |
| `audio_type` | str \| None | its media type (`audio/wav`) |
| `audio_seconds` | float \| None | its length, as the browser measured it |
| `occurred_on` | date | local day it was captured |
| `created_at`, `updated_at` | datetime | UTC |

Whether a capture still needs you is computed, never stored (Rules).

### `capture_item`

| Field | Type | Notes |
| ----- | ---- | ----- |
| `capture_id` | int | FK `capture` |
| `position` | int | order in the capture |
| `kind`, `state` | enum | kind above; `proposed`, `auto_filed`, `approved`, `discarded` |
| `title`, `body` | str | short title in your words; a note's full text |
| `span` | str \| None | the words of the capture this item came from |
| `when_words` | str \| None | the date and time words read ("friday at 3pm") |
| `due_on`, `start_time`, `end_time` | date, time | due date (or the day of a tick or value) and a time block |
| `priority` | enum \| None | only when you said it |
| `target` | str \| None | what it acts on: a habit or metric slug, a task id |
| `value` | float \| None | a metric value |
| `place_kind`, `place_key` | enum, str | the chosen place (an id, or a habit slug); both or neither |
| `candidates` | JSON | the suggested places `{kind, key, label, score}` |
| `corrections` | JSON | field names you changed |
| `result_kind`, `result_id` | str, int | what approving created (task, note, goal, entry, …) |
| `decided_at` | datetime \| None | when it was filed or discarded |

### `note`

| Field | Type | Notes |
| ----- | ---- | ----- |
| `text` | str | |
| `occurred_on` | date | local day, indexed |
| `ambition_id`, `goal_id`, `milestone_id`, `chapter_id`, `side_quest_id`, `task_id`, `habit_id` | int \| None | at most one (`ck_note_at_most_one_link`); none = unlinked |
| `capture_item_id` | int \| None | the item it came from |
| `created_at`, `updated_at` | datetime | |

Every foreign key is `ON DELETE RESTRICT`. Notes are exported and imported with their link
(quest links by file id, a habit by slug); captures are the Inbox's working state and are not
exported, and `import --replace` clears them.

## Rules and calculations

Pure functions in `src/atlas/domain/capture.py` and `src/atlas/domain/when.py`; the service
(`src/atlas/services/capture.py`) loads what exists and files items.

### Speech to text (`transcribe_capture`)

A voice capture is stored `recorded` with its audio (at most 20 MB, about ten minutes; it must be
`audio/*`). In the background it becomes `transcribing`, then one
`POST {ATLAS_SPEECH_URL}/v1/audio/transcriptions` (multipart `file`, `model` =
`ATLAS_SPEECH_MODEL`, `response_format=json`; timeout 120 s) returns `{text, language?}`. The
text (spaces collapsed) becomes `transcript_raw`, the audio is dropped, and the capture goes on
to `parsing` like a typed one.

The recording is **kept** (`recorded`, with the reason in `error`) when `ATLAS_SPEECH_URL` is
not set, the server does not answer or answers with an error, or it hears nothing. **Convert
now** (`retry` without text) and **Convert all** (`POST /captures/convert-waiting`) send kept
recordings again, oldest first; text you type for a recording replaces it (`retry` with text);
**Discard** drops it. A recording is never sent anywhere but the speech server you set.

Any OpenAI-style transcription server works. `tools/speech_server.py` is the one to use: it
loads Parakeet TDT 0.6B v3 (int8, through onnx-asr; 25 European languages) once and listens on
127.0.0.1:8090.

### Cleanup (`clean_transcript`)

Removes filler words (um, uh, ehm, hmm, "you know,", "tipo,", "cioè,", "insomma,"), collapses
spaces, fixes spacing around punctuation, capitalizes the first letter, and ends with a full
stop. Your wording is kept.

### Splitting

- **Local model** (`services/capture_model.py`), when `ATLAS_MODEL_URL` is set: one
  `POST {url}/v1/chat/completions` (llama.cpp `llama-server` or Ollama) at temperature 0 with
  the answer forced to a JSON schema (`items[]` of `kind`, `title`, `text`, `when`, `priority`,
  `ref`, `value`). The fixed instructions come first, unchanged between calls, so the server can
  reuse them from its prompt cache. The user message lists what the model may refer to (the 15
  places closest to the text, up to 25 habits you tick, up to 25 of your metrics, the 10 closest
  open tasks) as `g2 Goal: Move to Copenhagen`, `h:pushups Habit: Pushups`, and so on, then the
  text. The model copies date words as said and refers by reference only. A tick, value, or
  completion that names nothing on the list becomes a note. A timeout is 90 s.
- **Rules** (`rule_proposals`), when no model is set, it fails, or it returns nothing: split on
  sentence ends, new lines, and joiners ("and then", "also", "then", "plus", "e poi", "poi",
  "inoltre", ", and"); drop leading "so", "ok", "well", "allora", "quindi"…; then per clause:
  1. "note", "idea", "thought", "I think", "nota", "penso che"… → **note**.
  2. "did", "done", "finished", "ho fatto", "finito"… + a habit you tick → **habit tick**;
     + an open task → **complete task**.
  3. A number + one of your metrics → **metric value**.
  4. "ambition", "side quest", "project", "goal", "I want to", "obiettivo", "voglio"… →
     **ambition**, **side quest**, or **goal**.
  5. Otherwise a **task**, with "I need to", "remember to", "devo", "ricordami di"… dropped.
  "Urgent", "important", "high priority", "urgente", "importante" set priority high; "low
  priority", "no rush", "senza fretta" set it low. A name matches when at least half of its
  words appear (prefix matches count 0.6).
- Titles drop the date words and are cut to 80 characters.

### Dates and times (`read_when`)

English and Italian, resolved against today in `ATLAS_TZ`. The first day phrase and the first
time phrase are read:

- today, tonight, oggi, stasera; tomorrow, domani; the day after tomorrow, dopodomani.
- A weekday (friday, venerdì, "next friday", "venerdì prossimo"): the next one after today.
- next week, la settimana prossima: next Monday. In N days or weeks, tra/fra N giorni or
  settimane (digits or one to ten in words). End of the month, fine mese: its last day.
- Dates: `2027-02-01`, `15/1`, `15/1/27`, "12 dicembre", "December 24th", "the 3rd of
  january". A day already past this year means next year.
- Times: "at 3pm", "alle 15", "15:30", "at noon", "from 9 to 11", "dalle 9 alle 11", "9-11am".
  An hour from 1 to 6 without am or pm is the afternoon. A time alone means today.
- A ticked habit or a value is dated the day said, never later than today.

### Places (`rank_places`)

Candidates are ranked by word overlap between the item's text and each place's title (case and
accents ignored, words of three letters or more, simple stemming, English and Italian stop
words), limited to the kinds the item can go under, top three with a score above zero. A place
the model picked comes first.

### States (`check_transition`)

`proposed` → `approved`, `discarded`, or `auto_filed`; `auto_filed` → `proposed` (undo, which
removes the note or the tick); `discarded` → `proposed` (undo). `approved` is final: change the
filed item itself. Editing is allowed only while `proposed`; a place must be one the kind can
take (`check_place`), and changing the kind drops a place the new kind cannot take.

A capture **needs review** while it is `recorded`, `transcribing`, `parsing`, or `failed`, or
has a `proposed` item (`needs_review`). In the SPA a capture is **running** while it is
`transcribing`, `parsing`, or `recorded` with no `error` (just sent); a `recorded` one with an
`error` is a **kept recording** and is not polled.

### Filing

| Kind | Filed as |
| ---- | -------- |
| task | `create_task` with title, body, place as parent (none: Inbox), priority (normal if unsaid), due date; a start time adds a time block on the due day (or the capture's day) in `ATLAS_TZ`, one hour long unless an end was said |
| note | `create_note` on the capture's day, linked to the place |
| habit tick | `set_habit_day(slug, day, done)` |
| metric value | `log_entry(slug, value, occurred_on=day)` |
| goal / side quest / ambition | `create_container`; a goal's ambition place becomes its `ambition_id`; the date is the due date (an ambition's target date) |
| complete task | `update_task(id, status=completed)` |

Notes and habit ticks are filed right after splitting (`auto_filed`); if filing fails they stay
`proposed`. **Approve all** files each waiting item it can and leaves the others waiting.

## API

Conventions: [api-conventions](../architecture/api-conventions.md). Every capture endpoint
returns the whole capture (`CaptureOut`, with its items).

| Method | Path | Purpose | Status |
| ------ | ---- | ------- | ------ |
| `GET` | `/captures` | Captures that still need you, newest first (`include_done=true` lists all) | implemented |
| `POST` | `/captures` | Store `{text, occurred_on?}` (201, `parsing`); it is split in the background | implemented |
| `POST` | `/captures/voice` | Store a recording (multipart `file`, `seconds?`, `occurred_on?`; 201, `recorded`); it is turned into text and split in the background (400 if empty, too large, or not audio) | implemented |
| `POST` | `/captures/convert-waiting` | Send every kept recording to the speech server again; answers `{converting}` | implemented |
| `GET` | `/captures/{capture_id}/audio` | A kept recording, to play it back (404 once it is text) | implemented |
| `GET` | `/captures/{capture_id}` | One capture | implemented |
| `POST` | `/captures/{capture_id}/retry` | Split again, with corrected `text` when given; decided items are kept. A kept recording without `text` is converted again; with `text`, the text replaces it | implemented |
| `POST` | `/captures/{capture_id}/approve-all` | File every waiting item that can be filed | implemented |
| `POST` | `/captures/{capture_id}/discard` | Discard every waiting item, or a kept recording | implemented |
| `PATCH` | `/capture-items/{item_id}` | Fix `kind`, `title`, `body`, `due_on`, `start_time`, `end_time`, `priority`, `target`, `value`, `place_kind` + `place_key` (409 unless waiting) | implemented |
| `POST` | `/capture-items/{item_id}/approve` | File it (409 unless waiting) | implemented |
| `POST` | `/capture-items/{item_id}/discard` | Discard it | implemented |
| `POST` | `/capture-items/{item_id}/undo` | Unfile a note or tick filed at once, or bring back a discarded item | implemented |
| `GET` | `/notes` | Notes, newest first (`linked`, or `link_kind` + `link_id`) | implemented |
| `POST` | `/notes` | Create `{text, occurred_on?, link_kind?, link_id?}` | implemented |
| `PATCH` | `/notes/{note_id}` | Change text, day, or link (`null` both to unlink) | implemented |
| `DELETE` | `/notes/{note_id}` | Delete | implemented |

Service functions:

| Function | Role |
| -------- | ---- |
| `create_capture` / `parse_capture` / `run_capture` | Store, split (model or rules), auto-file; `run_capture` runs in its own session after the request, transcribes first when there is a recording, and marks unexpected errors `failed` |
| `create_voice_capture` / `transcribe_capture` / `waiting_recordings` / `run_waiting_recordings` / `get_recording` | Voice: store a recording, turn it into text or keep it, convert kept ones |
| `transcribe` | The speech server call (`services/capture_speech.py`) |
| `update_item` / `approve_item` / `approve_all` / `discard_item` / `undo_item` / `retry_capture` / `discard_capture` | Review |
| `build_catalog` | What items can go under or act on: active quest items, habits you tick, your own metrics, open tasks |
| `ask_model` | The local model call (`services/capture_model.py`) |
| `create_note` / `list_notes` / `update_note` / `delete_note` | Notes (`services/notes.py`) |

## Screens

**Speak** (`components/capture/VoiceButton.tsx`, in the header on every page but Focus): a
bright cyan button (the `voice` colour token, apart from the orange Add) with a mic; "Speak"
beside it on wide screens. Tap to start; the browser asks for the microphone once. While it
listens the button keeps its colour, glows wider and shows a stop square ("Send"), and a glass
capsule like the dock appears (`.voice-bar`): the orb player's five bars rising with your voice,
**Listening**, the time (m:ss), **Cancel**, and **Send**. It floats under the header; on Home, on a
wide screen, it sits in the middle of the header, which is empty there.
Enter sends, Esc cancels, and it sends by itself after five minutes. Then the panel shows
"Sending…", "Turning speech into text…", "Splitting into items…", and how it ended ("Got it: 2
to review · 1 filed.", "Recording kept to turn into text later.", the error) with **Review in
Inbox** (not on the Inbox) for six seconds. How it ended shows as a coloured icon beside plain words. The bar floats, so nothing on the page moves.
Under half a second is "too short". The microphone needs a secure address (localhost, or HTTPS
through `tailscale serve`); elsewhere the panel says so (`lib/voice.ts`).

The button tells the rest of the page what it is doing (`web/src/lib/voiceSignal.ts`): a phase,
`listening` (starting or recording), `thinking` (sending or working), then the result's tone
`good` / `warn` / `bad` while it shows, else `idle` (`signalFor`), and the live input level and spectrum
(`voiceSpectrum`, from `VoiceRecording.spectrum`) while it listens. Anything may start or send a recording by dispatching `atlas:voice-toggle`
(`toggleVoice`); Home's orb does this when pressed, and the floating orb from its menu ([home](home.md)).

**Inbox** (`/quests/inbox`, `InboxPage.tsx`; [quests](quests.md#screens)) is the capture
point, one column of sections:

- **Tell Atlas** (`components/capture/CaptureBox.tsx`): a three-line box, "Tell Atlas anything:
  tasks, ideas, what you did today. It splits it for you." **Capture** or Ctrl + Enter sends it.
- **Processing**: captures on their way ("Turning speech into text…", "Splitting into items…";
  the page looks again every 1.5 s), kept recordings (**Voice memo** and its length, a player,
  the reason, **Convert now**, **Type it instead**, **Discard**), and failed ones (the reason and
  **Try again**).
- **To review**: one glass card per capture (`CaptureCard.tsx`): the cleaned text (a small mic
  marks what you said; the pencil
  fixes it and **Split again**), one row per item (`CaptureItemRow.tsx`), and a footer with
  "2 to review · 1 filed", who sorted it ("Sorted by the built-in rules", "Sorted by
  qwen3.5-2b in 3.2 s", "The local model didn't answer, so the built-in rules sorted it"),
  **Approve all** (two or more waiting), and **Discard the rest**.
- A waiting item row: the kind (a select: Task, Note, Goal, Side quest, Ambition), the title
  (edit in place, saved on Enter or leaving the field), **Approve**, and discard (×). Then, by
  kind: the habit or metric it acts on, the value, the date (Due, or Day for a tick or value),
  From and to times and the priority (tasks). Then the places: the suggestions as chips with the
  chosen one highlighted, **Inbox** (task) / **Unlinked** (note) / **No place**, and **Other…**
  (the organize picker). Last, quiet: From "the words it came from" · read "friday" as the date.
- A filed or discarded row is one line: a tick, kind, title and place, **Filed** or
  **Discarded**, **Open** when it has a page, and **Undo** for a note or tick filed at once or a
  discarded item. Captures you finish stay on screen until you leave the page.
- **Tasks to organize**: the Inbox tasks, as before ([quests](quests.md#screens)).
- **Unlinked notes** (`UnlinkedNotes.tsx`): each note with its day, **Link** (the organize
  picker) and **Delete**.

## Tests

- `tests/domain/test_when.py`, `tests/domain/test_capture.py`
- `tests/services/test_capture.py` (rules and a fake model transport), `tests/services/test_capture_voice.py` (a fake speech transport), `tests/services/test_port.py` (notes round trip)
- `tests/api/test_captures.py`
- `web/src/lib/capture.test.ts`, `web/src/lib/voice.test.ts` (WAV encoding),
  `web/src/components/capture/VoiceButton.test.tsx`, `web/src/components/quests/InboxItem.test.tsx`

`tools/bench_capture.py` measures speech to text and splitting on the machine that will run
Atlas; `tools/bench_samples.txt` holds English and Italian samples.

## Status

Phases 2 and 3 of the design are implemented: typed capture, parse, and review, and voice on
the PC (Speak on every page, Parakeet through `tools/speech_server.py`, recordings kept while the
speech server is down). Speed on the laptop is not measured yet (`tools/bench_capture.py`).
Next: the Inbox and Notes rebuild (Note for today replaced by notes, notes on item pages, journal migration), then
the phone (HTTPS through `tailscale serve`, offline memos). Not yet: changing the habit, metric,
or task an item acts on from the row; keyboard shortcuts; learning from corrections; counting
items to review in the Inbox badge (it counts Inbox tasks only).
