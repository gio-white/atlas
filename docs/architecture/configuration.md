# Configuration

Code: `server/src/settings.rs`.

| Variable   | Default                         | Meaning                                                                      |
| ---------- | ------------------------------- | ---------------------------------------------------------------------------- |
| `ATLAS_DB` | `~/.local/share/atlas/atlas.db` | SQLite database file; the parent directory is created if missing             |
| `ATLAS_TZ` | system local timezone           | IANA name (`Europe/Berlin`) used to resolve "today" into `Entry.occurred_on` |
| `ATLAS_PORT` | `8000` | The port on `127.0.0.1` |
| `ATLAS_GOOGLE_CLIENT_ID` | unset | OAuth client ID from your own Google Cloud project; turns on [Google Calendar](../domain/calendars.md) |
| `ATLAS_GOOGLE_CLIENT_SECRET` | unset | That client's secret. Set both or neither (one alone stops Atlas from starting) |
| `ATLAS_MODEL_URL` | unset | Base URL of a local model server (`http://127.0.0.1:8080` for llama.cpp's `llama-server`, `http://127.0.0.1:11434` for Ollama) that [capture](../domain/capture.md) uses to split what you say into items. Unset: the built-in rules split it. Must start with `http://` or `https://` |
| `ATLAS_MODEL_NAME` | `local` | The model name sent to that server (Ollama needs the pulled model's name, such as `gemma4:e2b`) |
| `ATLAS_SPEECH_URL` | unset | Base URL of a local speech-to-text server with the OpenAI-style `/v1/audio/transcriptions` endpoint (`http://127.0.0.1:8090` for `tools/speech_server.py`) that turns [voice captures](../domain/capture.md) into text. Unset: recordings are kept in the Inbox until it is set. Must start with `http://` or `https://` |
| `ATLAS_SPEECH_MODEL` | `parakeet` | The model name sent to that server |
| `ATLAS_ALLOWED_HOSTS` | none | More names Atlas answers to, separated by commas (`atlas.home, laptop`), without `http://` or a port. `localhost`, IP addresses, and Tailscale names (`*.ts.net`) always work ([who may call](api-conventions.md#who-may-call)) |
| `ATLAS_GOOGLE_REDIRECT_URI` | derived | Overrides the sign-in callback (default: `/calendars/google/callback` on the address the browser used, with `127.0.0.1` spelled `localhost`) |

`Settings::load` reads them once, at start; `Settings::from` takes any lookup, so tests never touch the real environment. `~/` in `ATLAS_DB` is expanded; a blank or unset value falls back to the default. A value that makes no sense, such as an `ATLAS_TZ` that is not a known IANA zone, stops Atlas with a sentence that says which, instead of silently drifting to UTC.

Opening the database (`server/src/db/mod.rs`), not reading the settings, creates the file and its folder, readable by your user only (`0700`, `0600`), and corrects the file at each start: it holds your days and, once connected, Google's tokens.

`cargo atlas serve` binds to `127.0.0.1` only. Single user, no login ([who may call](api-conventions.md#who-may-call)).

A debug build (`cargo run`, never `cargo atlas`) also believes an `x-atlas-now` header, so a test can ask at any time of any day, and `ATLAS_GOOGLE_STANDIN`, an address to ask instead of Google.
