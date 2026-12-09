from datetime import UTC, datetime
from urllib.parse import parse_qs, urlsplit
from zoneinfo import ZoneInfo

from atlas.domain.calendars import (
    CALENDAR_SCOPE,
    consent_url,
    parse_calendar_list,
    parse_event,
)

ROME = ZoneInfo("Europe/Rome")


def test_consent_url_asks_offline_read_only_access():
    url = consent_url("client-1", "http://localhost:8000/calendars/google/callback", "s1")
    query = parse_qs(urlsplit(url).query)
    assert urlsplit(url).netloc == "accounts.google.com"
    assert query["scope"] == [CALENDAR_SCOPE]
    assert query["access_type"] == ["offline"]
    assert query["prompt"] == ["consent"]
    assert query["state"] == ["s1"]
    assert query["redirect_uri"] == ["http://localhost:8000/calendars/google/callback"]


def test_calendar_list_puts_primary_first_and_skips_hidden_ones():
    entries = parse_calendar_list(
        {
            "items": [
                {"id": "family", "summary": "Family", "backgroundColor": "#33b679"},
                {"id": "me@example.com", "summary": "Me", "primary": True, "selected": True},
                {"id": "old", "summary": "Old", "hidden": True},
                {"id": "work", "summary": "W", "summaryOverride": "Work", "selected": True},
            ]
        }
    )
    assert [entry.external_id for entry in entries] == ["me@example.com", "family", "work"]
    assert entries[0].primary and entries[0].selected
    assert entries[1].color == "#33b679" and not entries[1].selected
    assert entries[2].name == "Work"


def test_timed_event_is_read_as_an_instant():
    event = parse_event(
        {
            "id": "e1",
            "summary": "Standup",
            "start": {"dateTime": "2026-11-10T09:30:00+01:00"},
            "end": {"dateTime": "2026-11-10T10:00:00+01:00"},
            "location": " Room 2 ",
        },
        ROME,
    )
    assert event is not None
    assert event.start_at == datetime(2026, 11, 10, 8, 30, tzinfo=UTC)
    assert event.end_at == datetime(2026, 11, 10, 9, 0, tzinfo=UTC)
    assert not event.all_day and event.location == "Room 2"


def test_all_day_event_spans_its_local_days():
    event = parse_event(
        {
            "id": "b",
            "summary": "Birthday",
            "start": {"date": "2026-11-12"},
            "end": {"date": "2026-11-13"},
        },
        ROME,
    )
    assert event is not None and event.all_day
    assert event.start_at == datetime(2026, 11, 11, 23, 0, tzinfo=UTC)
    assert event.end_at == datetime(2026, 11, 12, 23, 0, tzinfo=UTC)


def test_cancelled_declined_and_untitled_events():
    base = {
        "start": {"dateTime": "2026-11-10T09:00:00Z"},
        "end": {"dateTime": "2026-11-10T10:00:00Z"},
    }
    assert parse_event({**base, "status": "cancelled"}, ROME) is None
    declined = {**base, "attendees": [{"self": True, "responseStatus": "declined"}]}
    assert parse_event(declined, ROME) is None
    untitled = parse_event({**base, "id": "x"}, ROME)
    assert untitled is not None and untitled.title == "Busy"
    assert parse_event({"id": "y"}, ROME) is None
