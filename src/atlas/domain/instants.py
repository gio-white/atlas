"""Instants: UTC in storage, local days on screen. SQLite hands datetimes back without a zone, so
every reader goes through `as_utc` before comparing or subtracting them."""

from datetime import UTC, date, datetime, time, timedelta, tzinfo


def as_utc(value: datetime) -> datetime:
    """Treat a naive datetime (as SQLite returns it) as UTC."""
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    if value.tzinfo is UTC:
        return value
    return value.astimezone(UTC)


def as_utc_or_none(value: datetime | None) -> datetime | None:
    return None if value is None else as_utc(value)


def interval_minutes(start: datetime, end: datetime) -> float:
    if start.tzinfo is not end.tzinfo or not (start.tzinfo is None or start.tzinfo is UTC):
        start, end = as_utc(start), as_utc(end)
    return (end - start).total_seconds() / 60


def local_date(instant: datetime, timezone: tzinfo) -> date:
    return as_utc(instant).astimezone(timezone).date()


def day_bounds(day: date, timezone: tzinfo) -> tuple[datetime, datetime]:
    """The local day as UTC instants: its midnight, and the next one."""
    start = datetime.combine(day, time.min, tzinfo=timezone)
    end = datetime.combine(day + timedelta(days=1), time.min, tzinfo=timezone)
    return start.astimezone(UTC), end.astimezone(UTC)


def naive_day_range(start: date, end: date, timezone: tzinfo) -> tuple[datetime, datetime]:
    """`start`'s midnight to the end of `end`, written the way SQLite stores instants (UTC
    without a zone), for a query's bounds."""
    first, _ = day_bounds(start, timezone)
    _, last = day_bounds(end, timezone)
    return first.replace(tzinfo=None), last.replace(tzinfo=None)
