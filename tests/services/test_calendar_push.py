from datetime import UTC, datetime, timedelta
from urllib.parse import unquote, urlsplit

import pytest
from sqlmodel import select

from atlas.db import CalendarPush, CalendarPushEvent
from atlas.domain.calendars import CALENDAR_SCOPE
from atlas.services import ConflictError, UpstreamError
from atlas.services.calendar_push import (
    CALENDAR_DELETED,
    PushWorker,
    push_sessions,
    push_view,
    set_sending,
)
from atlas.services.calendars import (
    calendars_view,
    clear_calendar_cache,
    disconnect_google,
    sync_calendars,
)
from atlas.services.google_api import RECONNECT, GoogleStatusError
from atlas.services.quests import create_task, update_task
from atlas.services.time_blocks import (
    cancel_time_block,
    complete_time_block,
    create_time_block,
    delete_time_block,
    miss_time_block,
    update_time_block,
)
from tests.services.test_calendars import FakeGoogle, connect

NOW = datetime(2026, 12, 22, 9, tzinfo=UTC)
HOUR = timedelta(hours=1)


class WritableGoogle(FakeGoogle):
    """`FakeGoogle` that also keeps the calendars and events Atlas makes."""

    def __init__(self):
        super().__init__()
        self.made: dict[str, dict[str, dict]] = {}
        self.writes: list[tuple[str, str]] = []
        self.offline = False
        self.lose_next_answer = False

    def get_json(self, url, params, token):
        if self.offline:
            raise UpstreamError("could not reach Google")
        path = urlsplit(url).path
        if "/calendars/" in path:
            name, _, rest = path.split("/calendars/")[1].partition("/")
            name = unquote(name)
            if name in self.made or name.startswith("made-"):
                if name not in self.made:
                    raise GoogleStatusError(404, "Not Found")
                return {"items": list(self.made[name].values())} if rest else {"id": name}
        return super().get_json(url, params, token)

    def send_json(self, method, url, body, token):
        if self.offline:
            raise UpstreamError("could not reach Google")
        parts = urlsplit(url).path.split("/calendars")[1].strip("/").split("/")
        self.writes.append((method, "/".join(parts)))
        if parts == [""]:
            name = f"made-{len(self.writes)}"
            self.made[name] = {}
            self.calendars.append({"id": name, "summary": body["summary"], "selected": True})
            return {"id": name}
        events = self.made.get(parts[0])
        if events is None:
            raise GoogleStatusError(404, "Not Found")
        if method == "POST":
            if body["id"] in events:
                raise GoogleStatusError(409, "duplicate")
            events[body["id"]] = body
        elif parts[2] not in events:
            raise GoogleStatusError(404 if method == "PUT" else 410)
        elif method == "PUT":
            events[parts[2]] = {"id": parts[2], **body}
        else:
            del events[parts[2]]
        if self.lose_next_answer:
            self.lose_next_answer = False
            raise UpstreamError("could not reach Google: timed out")
        return {}

    @property
    def shown(self):
        [events] = self.made.values()
        return sorted((e["start"]["dateTime"][:16], e["summary"]) for e in events.values())


@pytest.fixture(autouse=True)
def google_env(monkeypatch):
    monkeypatch.setenv("ATLAS_TZ", "Europe/Copenhagen")
    monkeypatch.setenv("ATLAS_GOOGLE_CLIENT_ID", "client-1")
    monkeypatch.setenv("ATLAS_GOOGLE_CLIENT_SECRET", "secret-1")
    clear_calendar_cache()


@pytest.fixture
def google(session):
    fake = WritableGoogle()
    connect(session, fake, send=True)
    return fake


def plan(session, title="Write", start=NOW + HOUR):
    task = create_task(session, title=title)
    return create_time_block(session, task_id=task.id, start_at=start, end_at=start + HOUR)


def push(session, google, **options):
    return push_sessions(session, http=google, now=NOW, **options)


def test_sessions_go_to_a_calendar_of_their_own_and_only_once(session, google):
    plan(session)
    assert push_view(session, now=NOW).pending == 1
    assert push(session, google)

    assert google.shown == [("2026-12-22T10:00", "Write")]
    assert [w[0] for w in google.writes] == ["POST", "POST"]
    view = push_view(session, now=NOW)
    assert (view.enabled, view.pending, view.error, view.sent_at) == (True, 0, None, NOW)
    assert push(session, google)
    assert len(google.writes) == 2


def test_every_kind_of_change_reaches_google(session, google):
    moved, renamed, deleted = plan(session), plan(session, "Read"), plan(session, "Drop")
    cancelled, done = plan(session, "Call off"), plan(session, "Run")
    push(session, google)

    update_time_block(session, moved.id, start_at=NOW + 3 * HOUR, end_at=NOW + 4 * HOUR)
    update_task(session, renamed.task_id, {"title": "Read slowly"})
    delete_time_block(session, deleted.id)
    cancel_time_block(session, cancelled.id)
    complete_time_block(session, done.id)
    assert push_view(session, now=NOW).pending == 5
    push(session, google)

    assert google.shown == [
        ("2026-12-22T10:00", "Read slowly"),
        ("2026-12-22T10:00", "✓ Run"),
        ("2026-12-22T12:00", "Write"),
    ]


def test_a_missed_session_leaves_google(session, google):
    block = plan(session, start=NOW - 3 * HOUR)
    push(session, google)
    assert len(google.shown) == 1
    miss_time_block(session, block.id, now=NOW)
    push(session, google)
    assert google.shown == []


def test_offline_keeps_the_change_for_later(session, google):
    plan(session)
    google.offline = True
    assert not push(session, google)
    view = push_view(session, now=NOW)
    assert view.pending == 1 and "could not reach Google" in view.error
    google.offline = False
    assert push(session, google)
    assert push_view(session, now=NOW).error is None
    assert len(google.shown) == 1


def test_a_lost_answer_never_makes_a_second_copy(session, google):
    plan(session)
    push(session, google)
    plan(session, "Read")
    google.lose_next_answer = True
    assert not push(session, google)
    assert push(session, google)
    assert [title for _, title in google.shown] == ["Read", "Write"]


def test_changes_made_in_google_are_put_back_and_your_own_events_stay(session, google):
    plan(session), plan(session, "Read", NOW + 5 * HOUR)
    push(session, google)
    [events] = google.made.values()
    first, second = list(events)
    events[first]["start"] = {"dateTime": "2026-12-25T10:00:00+01:00"}
    del events[second]
    events["mine"] = {
        "id": "mine",
        "summary": "Added by hand",
        "start": {"dateTime": "2026-12-23T10:00:00Z"},
        "end": {"dateTime": "2026-12-23T11:00:00Z"},
    }
    events["stray"] = {**events[first], "id": "stray"}

    push(session, google)
    assert len(events) == 3  # Not read back, so nothing was noticed yet.
    push(session, google, check=True)

    assert google.shown == [
        ("2026-12-22T10:00", "Write"),
        ("2026-12-22T14:00", "Read"),
        ("2026-12-23T10:00", "Added by hand"),
    ]
    before = len(google.writes)
    push(session, google, check=True)
    assert len(google.writes) == before


def test_deleting_the_calendar_in_google_stops_sending(session, google):
    plan(session)
    push(session, google)
    google.made.clear()
    push(session, google, check=True)
    view = push_view(session, now=NOW)
    assert (view.enabled, view.error, view.pending) == (False, CALENDAR_DELETED, 0)

    set_sending(session, enabled=True)
    push(session, google)
    assert google.shown == [("2026-12-22T10:00", "Write")]


def test_an_event_deleted_in_google_is_made_again_when_its_session_moves(session, google):
    block = plan(session)
    push(session, google)
    [events] = google.made.values()
    events.clear()
    update_time_block(session, block.id, start_at=NOW + 2 * HOUR, end_at=NOW + 3 * HOUR)
    assert push(session, google)
    assert google.shown == [("2026-12-22T11:00", "Write")]


def test_turning_it_off_takes_out_what_is_ahead_and_on_again_adds_no_copies(session, google):
    plan(session, "Past", NOW - 3 * HOUR), plan(session, "Ahead")
    push(session, google)
    set_sending(session, enabled=False)
    push(session, google)
    assert [title for _, title in google.shown] == ["Past"]
    plan(session, "Later")
    assert push_view(session, now=NOW).pending == 0

    set_sending(session, enabled=True)
    push(session, google)
    assert sorted(title for _, title in google.shown) == ["Ahead", "Later", "Past"]


def test_old_sessions_stay_in_google_and_are_forgotten_here(session, google):
    plan(session)
    push(session, google)
    later = NOW + timedelta(days=40)
    plan(session, "New", later + HOUR)
    push_sessions(session, http=google, now=later)
    assert [title for _, title in google.shown] == ["Write", "New"]
    assert len(session.exec(select(CalendarPushEvent)).all()) == 1


def test_the_atlas_calendar_is_not_drawn_beside_the_sessions(session, google):
    plan(session)
    push(session, google)
    sync_calendars(session, http=google)
    assert [c.name for c in calendars_view(session).calendars] == ["Me", "Family"]


def test_sending_needs_google_to_allow_it(session):
    google = WritableGoogle()
    google.scope = CALENDAR_SCOPE
    with pytest.raises(ConflictError):
        set_sending(session, enabled=True)
    connect(session, google)
    with pytest.raises(ConflictError):
        set_sending(session, enabled=True)
    connect(session, google, send=True)  # The second box left unticked.
    view = push_view(session)
    assert not view.enabled and "unticked" in view.error
    plan(session)
    push(session, google)
    assert google.writes == []


def test_an_expired_sign_in_waits_for_you(session, google):
    plan(session)
    google.expired_tokens = {f"token-{n}" for n in range(9)}
    google.refresh_fails = True
    row = session.exec(select(CalendarPush)).one()
    row_account = calendars_view(session).account
    google.send_json = lambda *a: google.get_json("x/calendars/primary", {}, a[3])
    assert not push(session, google)
    view = push_view(session, now=NOW)
    assert view.error == RECONNECT and view.needs_sign_in and view.enabled
    assert row.email == row_account


def test_disconnecting_clears_what_is_ahead_and_reconnecting_goes_on(session, google):
    start = datetime.now(UTC) + HOUR
    plan(session, start=start)
    push_sessions(session, http=google)
    disconnect_google(session, http=google)
    assert google.shown == []
    assert calendars_view(session).sessions.enabled is False

    connect(session, google, send=True)
    push_sessions(session, http=google)
    assert len(google.made) == 1 and len(google.shown) == 1


def test_another_account_starts_afresh(session, google, monkeypatch):
    plan(session)
    push(session, google)
    other = WritableGoogle()
    monkeypatch.setattr(
        other,
        "get_json",
        lambda url, params, token: (
            {"id": "other@example.com"}
            if url.endswith("/primary")
            else WritableGoogle.get_json(other, url, params, token)
        ),
    )
    connect(session, other, send=True)
    push(session, other)
    assert len(other.shown) == 1


def test_the_worker_waits_longer_after_each_failure(engine_factory, monkeypatch):
    at = [0.0]
    asked = []
    monkeypatch.setattr(
        "atlas.services.calendar_push.push_sessions",
        lambda session, *, check, http: asked.append((at[0], check)) or at[0] >= 60,
    )
    monkeypatch.setattr(PushWorker, "_cleared", lambda self: False)
    worker = PushWorker(engine_factory, WritableGoogle(), clock=lambda: at[0])
    for second in range(0, 1001, 10):
        at[0] = float(second)
        worker.look()
    times = [when for when, _ in asked]
    assert times[:5] == [0, 20, 60, 70, 80]
    assert [when for when, check in asked if check] == [0, 20, 60, 960]


def test_the_worker_goes_on_at_once_after_a_new_sign_in(engine_factory):
    at = [0.0]
    google = WritableGoogle()
    worker = PushWorker(engine_factory, google, clock=lambda: at[0])
    with engine_factory() as session:
        connect(session, google, send=True)
        plan(session, start=datetime.now(UTC) + HOUR)
        google.offline = True
        worker.look()
        google.offline = False
        at[0] = 10.0
        worker.look()
        assert google.made == {}
        connect(session, google, send=True)
        worker.look()
    assert len(google.shown) == 1


@pytest.fixture
def engine_factory():
    from atlas.db import create_memory_engine, init_schema, make_session_factory

    engine = create_memory_engine()
    init_schema(engine)
    return make_session_factory(engine)
