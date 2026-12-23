"""Reading and writing single fields of an export file, shared by `port` and `quest_port`."""

from datetime import date, datetime
from typing import Any

from atlas.domain.instants import as_utc
from atlas.services.errors import ValidationError


def require_field(raw: dict[str, Any], key: str) -> Any:
    if key not in raw or raw[key] is None or raw[key] == "":
        raise ValidationError(f"import is missing required field {key!r}")
    return raw[key]


def iso_date(value: date | None) -> str | None:
    return value.isoformat() if value is not None else None


def iso_dt(value: datetime | None) -> str | None:
    return None if value is None else as_utc(value).isoformat()


def parse_date(raw: str | date) -> date:
    if isinstance(raw, datetime):
        return raw.date()
    if isinstance(raw, date):
        return raw
    return date.fromisoformat(raw)


def parse_optional_date(raw: str | date | None) -> date | None:
    return None if raw is None or raw == "" else parse_date(raw)


def parse_datetime(raw: str | datetime | None) -> datetime | None:
    """An instant from a file; one without a zone is UTC."""
    if raw is None or raw == "":
        return None
    return as_utc(raw if isinstance(raw, datetime) else datetime.fromisoformat(raw))
