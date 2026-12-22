from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, unquote, urlsplit

import pytest
from sqlmodel import select

from atlas.db import CalendarSource, GoogleAccount
from atlas.domain.calendars import SEND_SCOPE
from atlas.services import ConflictError, UpstreamError, ValidationError
from atlas.services.calendars import (
    GoogleAuthError,
    calendar_events,
    calendars_view,
    clear_calendar_cache,
    disconnect_google,
    finish_google_sign_in,
    start_google_sign_in,
    sync_calendars,
    update_calendar,
)

START = datetime(2026, 11, 9, tzinfo=UTC)
END = START + timedelta(days=7)
REDIRECT = "http://localhost:8000/calendars/google/callback"


class FakeGoogle:
    """Answers like Google: tokens, the calendar list, and events per calendar id."""

    def __init__(self):
        self.calls: list[tuple[str, dict]] = []
        self.calendars = [
            {
                "id": "me@example.com",
                "summary": "Me",
                "primary": True,
                "backgroundColor": "#4285f4",
            },
            {"id": "family#x", "summary": "Family", "backgroundColor": "#33b679"},
        ]
        self.events = {
            "me@example.com": [
                {
                    "id": "e1",
                    "summary": "Standup",
                    "start": {"dateTime": "2026-11-10T09:00:00Z"},
                    "end": {"dateTime": "2026-11-10T09:30:00Z"},
                }
            ],
            "family#x": [{"id": "b1", "summary": "Birthday", "start": {"date": "2026-11-12"}}],
        }
        self.expired_tokens: set[str] = set()
        self.refresh_fails = False
        self.broken: set[str] = set()
        self.issued = 0
        self.scope: str | None = None

    def post_form(self, url, data):
        self.calls.append((url, data))
        if url.endswith("/revoke"):
            return {}
        if data["grant_type"] == "refresh_token" and self.refresh_fails:
            raise GoogleAuthError("expired")
        self.issued += 1
        tokens = {"access_token": f"token-{self.issued}", "expires_in": 3600}
        if data["grant_type"] == "authorization_code":
            tokens["refresh_token"] = "refresh-1"
            if self.scope is not None:
                tokens["scope"] = self.scope
        return tokens

    def get_json(self, url, params, token):
        self.calls.append((url, params))
        if token in self.expired_tokens:
            raise GoogleAuthError("401")
        path = urlsplit(url).path
        if path.endswith("/calendars/primary"):
            return {"id": "me@example.com"}
        if path.endswith("/calendarList"):
            return {"items": self.calendars}
        calendar = unquote(path.split("/calendars/")[1].removesuffix("/events"))
        if calendar in self.broken:
            raise UpstreamError("Google answered 404")
        return {"items": self.events.get(calendar, [])}


@pytest.fixture(autouse=True)
def google_env(monkeypatch):
    monkeypatch.setenv("ATLAS_TZ", "UTC")
    monkeypatch.setenv("ATLAS_GOOGLE_CLIENT_ID", "client-1")
    monkeypatch.setenv("ATLAS_GOOGLE_CLIENT_SECRET", "secret-1")
    clear_calendar_cache()
    yield
    clear_calendar_cache()


def connect(session, google, *, send=False):
    url = start_google_sign_in(redirect_uri=REDIRECT, return_to="/quests/plan", send=send)
    state = parse_qs(urlsplit(url).query)["state"][0]
    return finish_google_sign_in(session, code="code-1", state=state, http=google)


def test_sign_in_stores_the_account_and_mirrors_its_calendars(session):
    google = FakeGoogle()
    assert connect(session, google) == "/quests/plan"

    view = calendars_view(session)
    assert view.configured and view.account == "me@example.com"
    assert [(c.name, c.primary, c.visible) for c in view.calendars] == [
        ("Me", True, True),
        ("Family", False, False),
    ]
    exchange = next(data for url, data in google.calls if data.get("grant_type"))
    assert exchange["redirect_uri"] == REDIRECT and exchange["code"] == "code-1"


def test_a_sign_in_state_works_once(session):
    google = FakeGoogle()
    url = start_google_sign_in(redirect_uri=REDIRECT, return_to="/quests/plan")
    state = parse_qs(urlsplit(url).query)["state"][0]
    finish_google_sign_in(session, code="c", state=state, http=google)
    with pytest.raises(ValidationError):
        finish_google_sign_in(session, code="c", state=state, http=google)


def test_without_a_client_sign_in_is_refused(session, monkeypatch):
    monkeypatch.delenv("ATLAS_GOOGLE_CLIENT_ID")
    monkeypatch.delenv("ATLAS_GOOGLE_CLIENT_SECRET")
    assert not calendars_view(session).configured
    with pytest.raises(ConflictError):
        start_google_sign_in(redirect_uri=REDIRECT, return_to="/")


def test_events_of_every_calendar_and_a_broken_one_reported_apart(session):
    google = FakeGoogle()
    connect(session, google)
    google.broken.add("family#x")

    answer = calendar_events(session, start=START, end=END, http=google)

    assert [event.title for event in answer.events] == ["Standup"]
    family = next(c for c in calendars_view(session).calendars if c.name == "Family")
    assert [(error.calendar_id, error.message) for error in answer.errors] == [
        (family.id, "Google answered 404")
    ]
    events_call = next(params for url, params in google.calls if url.endswith("/events"))
    assert events_call["singleEvents"] == "true"
    assert events_call["timeMin"] == "2026-11-09T00:00:00Z"


def test_events_are_cached_until_refreshed(session):
    google = FakeGoogle()
    connect(session, google)
    calendar_events(session, start=START, end=END, http=google)
    before = len(google.calls)
    calendar_events(session, start=START, end=END, http=google)
    assert len(google.calls) == before
    calendar_events(session, start=START, end=END, refresh=True, http=google)
    assert len(google.calls) > before


def test_an_expired_access_token_is_refreshed_once(session):
    google = FakeGoogle()
    connect(session, google)
    account = session.exec(select(GoogleAccount)).one()
    google.expired_tokens.add(account.access_token)

    answer = calendar_events(session, start=START, end=END, http=google)

    assert {event.title for event in answer.events} == {"Standup", "Birthday"}
    assert session.exec(select(GoogleAccount)).one().access_token not in google.expired_tokens


def test_a_revoked_grant_asks_to_reconnect(session):
    google = FakeGoogle()
    connect(session, google)
    account = session.exec(select(GoogleAccount)).one()
    google.expired_tokens.add(account.access_token)
    google.refresh_fails = True

    answer = calendar_events(session, start=START, end=END, http=google)

    assert answer.events == []
    assert answer.errors[0].calendar_id is None
    assert "Reconnect" in answer.errors[0].message


def test_sync_keeps_your_toggles_and_drops_removed_calendars(session):
    google = FakeGoogle()
    connect(session, google)
    me = calendars_view(session).calendars[0]
    update_calendar(session, me.id, visible=False)
    google.calendars = [
        {**google.calendars[0], "summary": "Me (renamed)"},
        {"id": "work", "summary": "Work", "selected": True},
    ]

    view = sync_calendars(session, http=google)

    assert [(c.name, c.visible) for c in view.calendars] == [
        ("Me (renamed)", False),
        ("Work", True),
    ]


def test_disconnect_forgets_tokens_and_calendars(session):
    google = FakeGoogle()
    connect(session, google)
    disconnect_google(session, http=google)
    assert session.exec(select(GoogleAccount)).all() == []
    assert session.exec(select(CalendarSource)).all() == []
    assert google.calls[-1][0].endswith("/revoke")
    assert calendar_events(session, start=START, end=END, http=google).events == []


def test_range_limits(session):
    with pytest.raises(ValidationError):
        calendar_events(session, start=END, end=START)
    with pytest.raises(ValidationError):
        calendar_events(session, start=START, end=START + timedelta(days=90))


def test_sign_in_needs_the_calendars_to_be_visible(session):
    google = FakeGoogle()
    google.scope = SEND_SCOPE
    with pytest.raises(ValidationError, match="tick every box"):
        connect(session, google)
    assert session.exec(select(GoogleAccount)).all() == []
