import os
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime, tzinfo
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

DB_ENV_VAR = "ATLAS_DB"
TZ_ENV_VAR = "ATLAS_TZ"
GOOGLE_CLIENT_ID_ENV_VAR = "ATLAS_GOOGLE_CLIENT_ID"
GOOGLE_CLIENT_SECRET_ENV_VAR = "ATLAS_GOOGLE_CLIENT_SECRET"
GOOGLE_REDIRECT_URI_ENV_VAR = "ATLAS_GOOGLE_REDIRECT_URI"
MODEL_URL_ENV_VAR = "ATLAS_MODEL_URL"
MODEL_NAME_ENV_VAR = "ATLAS_MODEL_NAME"
SPEECH_URL_ENV_VAR = "ATLAS_SPEECH_URL"
SPEECH_MODEL_ENV_VAR = "ATLAS_SPEECH_MODEL"
ALLOWED_HOSTS_ENV_VAR = "ATLAS_ALLOWED_HOSTS"
API_DOCS_ENV_VAR = "ATLAS_API_DOCS"
DEFAULT_DB_PATH = Path.home() / ".local" / "share" / "atlas" / "atlas.db"


class SettingsError(ValueError):
    pass


@dataclass(frozen=True)
class Settings:
    db_path: Path
    timezone: tzinfo
    google: "GoogleClient | None" = None
    model: "LocalModel | None" = None
    speech: "SpeechServer | None" = None
    allowed_hosts: tuple[str, ...] = ()
    api_docs: bool = False

    def today(self) -> date:
        return datetime.now(self.timezone).date()


def load_settings(env: Mapping[str, str] | None = None) -> Settings:
    source = os.environ if env is None else env
    return Settings(
        db_path=_resolve_db_path(source.get(DB_ENV_VAR)),
        timezone=_resolve_timezone(source.get(TZ_ENV_VAR)),
        google=_resolve_google(source),
        model=_resolve_model(source),
        speech=_resolve_speech(source),
        allowed_hosts=_resolve_allowed_hosts(source),
        api_docs=_is_on(source.get(API_DOCS_ENV_VAR)),
    )


@dataclass(frozen=True)
class LocalModel:
    """A language model server on this machine that capture uses to split what you said into
    items: llama.cpp's `llama-server` or Ollama, through their OpenAI-style chat endpoint."""

    url: str
    name: str


def _resolve_model(source: Mapping[str, str]) -> LocalModel | None:
    url = (source.get(MODEL_URL_ENV_VAR) or "").strip().rstrip("/")
    if not url:
        return None
    if not url.startswith(("http://", "https://")):
        raise SettingsError(f"{MODEL_URL_ENV_VAR} must start with http:// or https://")
    name = (source.get(MODEL_NAME_ENV_VAR) or "").strip() or "local"
    return LocalModel(url=url, name=name)


@dataclass(frozen=True)
class SpeechServer:
    """A speech-to-text server on this machine that turns voice captures into text, through
    the OpenAI-style `/v1/audio/transcriptions` endpoint (`tools/speech_server.py` serves one)."""

    url: str
    name: str


def _resolve_speech(source: Mapping[str, str]) -> SpeechServer | None:
    url = (source.get(SPEECH_URL_ENV_VAR) or "").strip().rstrip("/")
    if not url:
        return None
    if not url.startswith(("http://", "https://")):
        raise SettingsError(f"{SPEECH_URL_ENV_VAR} must start with http:// or https://")
    name = (source.get(SPEECH_MODEL_ENV_VAR) or "").strip() or "parakeet"
    return SpeechServer(url=url, name=name)


@dataclass(frozen=True)
class GoogleClient:
    """The OAuth client (from your own Google Cloud project) that Google Calendar sign-in uses.
    `redirect_uri` is None when Atlas derives it from the address the request came to."""

    client_id: str
    client_secret: str
    redirect_uri: str | None


def _resolve_google(source: Mapping[str, str]) -> GoogleClient | None:
    client_id = (source.get(GOOGLE_CLIENT_ID_ENV_VAR) or "").strip()
    secret = (source.get(GOOGLE_CLIENT_SECRET_ENV_VAR) or "").strip()
    if not client_id and not secret:
        return None
    if not client_id or not secret:
        raise SettingsError(
            f"set both {GOOGLE_CLIENT_ID_ENV_VAR} and {GOOGLE_CLIENT_SECRET_ENV_VAR}, or neither"
        )
    redirect = (source.get(GOOGLE_REDIRECT_URI_ENV_VAR) or "").strip() or None
    return GoogleClient(client_id=client_id, client_secret=secret, redirect_uri=redirect)


def _resolve_allowed_hosts(source: Mapping[str, str]) -> tuple[str, ...]:
    """Extra names Atlas answers to (`api/guard.py`), separated by commas: names alone, since a
    whole address or a wildcard would look allowed and never match."""
    names = [name.strip().lower() for name in (source.get(ALLOWED_HOSTS_ENV_VAR) or "").split(",")]
    for name in names:
        if any(mark in name for mark in "/:* "):
            raise SettingsError(
                f"{ALLOWED_HOSTS_ENV_VAR} takes names such as atlas.home, without http://, a "
                f"port, or *; got {name!r}"
            )
    return tuple(name for name in names if name)


def _is_on(raw: str | None) -> bool:
    return (raw or "").strip().lower() in {"1", "on", "yes", "true"}


def _resolve_db_path(raw: str | None) -> Path:
    if raw is None or not raw.strip():
        return DEFAULT_DB_PATH
    return Path(raw).expanduser()


def _resolve_timezone(raw: str | None) -> tzinfo:
    if raw is None or not raw.strip():
        return _system_timezone()
    try:
        return ZoneInfo(raw.strip())
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise SettingsError(f"{TZ_ENV_VAR}={raw!r} is not a known IANA time zone") from exc


def _system_timezone() -> tzinfo:
    local = datetime.now().astimezone().tzinfo
    if local is None:
        raise SettingsError("the system time zone could not be determined; set ATLAS_TZ")
    return local
