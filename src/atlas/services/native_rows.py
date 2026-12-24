"""Rows exactly as SQLite holds them: dates and times as text, enums by name. Turning thousands of
cells into Python dates costs more than the calculation they are for, and the Rust engine reads
the text itself."""

from datetime import UTC, date, datetime, time, timedelta, tzinfo
from functools import lru_cache
from typing import Any

from sqlalchemy.sql import Select
from sqlmodel import Session

_EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
_MICROSECOND = timedelta(microseconds=1)


def raw_rows(session: Session, statement: Select[Any]) -> list[Any]:
    """`statement`'s rows as plain tuples, without type conversion."""
    session.flush()
    result = session.connection().execute(statement)
    try:
        return result.cursor.fetchall()
    finally:
        result.close()


def midnights(start: date, end: date, timezone: tzinfo) -> list[int]:
    """The instant each day from `start` to `end` begins at and the one after `end`, in
    microseconds since 1970. Rust gets them from here, so both engines read clock changes from
    the same time zone data. With `end` before `start` it is `start`'s alone: no days."""
    days = max((end - start).days + 1, 0)
    return [_midnight(start + timedelta(days=offset), timezone) for offset in range(days + 1)]


@lru_cache(maxsize=1 << 14)
def _midnight(day: date, timezone: tzinfo) -> int:
    return (datetime.combine(day, time.min, tzinfo=timezone) - _EPOCH) // _MICROSECOND
