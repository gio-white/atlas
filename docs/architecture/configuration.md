# Configuration

Code: `src/atlas/settings.py`.

| Variable   | Default                         | Meaning                                                                      |
| ---------- | ------------------------------- | ---------------------------------------------------------------------------- |
| `ATLAS_DB` | `~/.local/share/atlas/atlas.db` | SQLite database file; the parent directory is created if missing             |
| `ATLAS_TZ` | system local timezone           | IANA name (`Europe/Berlin`) used to resolve "today" into `Entry.occurred_on` |
| `ATLAS_NATIVE` | on when built | `off` (or `0`, `no`) answers with Python even when the [Rust engine](native.md) is built |
| `ATLAS_GOOGLE_CLIENT_ID` | unset | OAuth client ID from your own Google Cloud project; turns on [Google Calendar](../domain/calendars.md) |
| `ATLAS_GOOGLE_CLIENT_SECRET` | unset | That client's secret. Set both or neither (one alone raises `SettingsError`) |
| `ATLAS_MODEL_URL` | unset | Base URL of a local model server (`http://127.0.0.1:8080` for llama.cpp's `llama-server`, `http://127.0.0.1:11434` for Ollama) that [capture](../domain/capture.md) uses to split what you say into items. Unset: the built-in rules split it. Must start with `http://` or `https://` |
| `ATLAS_MODEL_NAME` | `local` | The model name sent to that server (Ollama needs the pulled model's name, such as `gemma4:e2b`) |
| `ATLAS_SPEECH_URL` | unset | Base URL of a local speech-to-text server with the OpenAI-style `/v1/audio/transcriptions` endpoint (`http://127.0.0.1:8090` for `tools/speech_server.py`) that turns [voice captures](../domain/capture.md) into text. Unset: recordings are kept in the Inbox until it is set. Must start with `http://` or `https://` |
| `ATLAS_SPEECH_MODEL` | `parakeet` | The model name sent to that server |
| `ATLAS_ALLOWED_HOSTS` | none | More names Atlas answers to, separated by commas (`atlas.home, laptop`), without `http://` or a port. `localhost`, IP addresses, and Tailscale names (`*.ts.net`) always work ([who may call](api-conventions.md#who-may-call)) |
| `ATLAS_API_DOCS` | off | `on` serves the interactive API pages at `/docs` and `/redoc`, which load scripts from a public CDN |
| `ATLAS_GOOGLE_REDIRECT_URI` | derived | Overrides the sign-in callback (default: `/calendars/google/callback` on the address the browser used, with `127.0.0.1` spelled `localhost`) |

`ATLAS_NATIVE` is read by `src/atlas/native/__init__.py` at each answer. `atlas/settings.py` reads the others into a frozen `Settings` value object via `load_settings(env=None)`, which defaults to `os.environ` and accepts an explicit mapping so tests never mutate the real environment. `~` in `ATLAS_DB` is expanded; a blank or unset value falls back to the default. An `ATLAS_TZ` that is not a known IANA zone raises `SettingsError` at load time instead of silently drifting to UTC. `Settings.today()` is the single place the wall clock is read for occurrence dates. The Google variables become `Settings.google` (a `GoogleClient`, or None when unset); the model variables become `Settings.model` (a `LocalModel`, or None) ([decision 0017](../decisions/0017-local-models-for-capture.md)).

Resolving the path is deliberately side-effect free: the database file and its parent directory are created by the engine module, not by reading configuration. The engine makes a new folder and the database file readable by your user only (`0700`, `0600`), and corrects the file at each start: it holds your days and, once connected, Google's tokens.

The API is served with `uv run atlas serve` or `uv run uvicorn atlas.api.app:app --reload`, bound to `127.0.0.1`. Single user, no auth, no remote exposure. CORS is limited to the Vite origins above.
