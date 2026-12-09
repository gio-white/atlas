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
DEFAULT_DB_PATH = Path.home() / ".local" / "share" / "atlas" / "atlas.db"


class SettingsError(ValueError):
    pass


@dataclass(frozen=True)
class Settings:
    db_path: Path
    timezone: tzinfo
    google: "GoogleClient | None" = None

    def today(self) -> date:
        return datetime.now(self.timezone).date()


def load_settings(env: Mapping[str, str] | None = None) -> Settings:
    source = os.environ if env is None else env
    return Settings(
        db_path=_resolve_db_path(source.get(DB_ENV_VAR)),
        timezone=_resolve_timezone(source.get(TZ_ENV_VAR)),
        google=_resolve_google(source),
    )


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
