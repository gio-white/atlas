from datetime import UTC, date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from atlas.domain.instants import (
    as_utc,
    as_utc_or_none,
    day_bounds,
    interval_minutes,
    local_date,
    naive_day_range,
)

ROME = ZoneInfo("Europe/Rome")


def test_as_utc_reads_a_stored_datetime_as_utc_and_converts_the_others():
    noon = datetime(2026, 8, 14, 12, tzinfo=UTC)
    assert as_utc(datetime(2026, 8, 14, 12)) == noon
    assert as_utc(noon) is noon
    assert as_utc(datetime(2026, 8, 14, 14, tzinfo=timezone(timedelta(hours=2)))) == noon
    assert as_utc_or_none(None) is None


def test_interval_minutes_counts_real_time_across_a_clock_change():
    # Rome's clocks go back an hour on 25 October 2026.
    start = datetime(2026, 10, 25, 1, tzinfo=ROME)
    end = datetime(2026, 10, 25, 4, tzinfo=ROME)
    assert interval_minutes(start, end) == 240
    assert interval_minutes(as_utc(start).replace(tzinfo=None), end) == 240


def test_a_local_day_is_as_long_as_it_really_is():
    start, end = day_bounds(date(2026, 10, 25), ROME)
    assert end - start == timedelta(hours=25)
    assert local_date(start, ROME) == date(2026, 10, 25)
    assert local_date(end, ROME) == date(2026, 10, 26)
    first, last = naive_day_range(date(2026, 10, 24), date(2026, 10, 25), ROME)
    assert first.tzinfo is None and last.tzinfo is None
    assert last - first == timedelta(hours=49)
