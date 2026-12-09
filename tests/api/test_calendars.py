from urllib.parse import parse_qs, urlsplit

import pytest

from atlas.api.deps import get_google_http
from atlas.services.calendars import clear_calendar_cache
from tests.services.test_calendars import FakeGoogle


@pytest.fixture
def google(client, monkeypatch):
    monkeypatch.setenv("ATLAS_TZ", "UTC")
    monkeypatch.setenv("ATLAS_GOOGLE_CLIENT_ID", "client-1")
    monkeypatch.setenv("ATLAS_GOOGLE_CLIENT_SECRET", "secret-1")
    clear_calendar_cache()
    fake = FakeGoogle()
    client.app.dependency_overrides[get_google_http] = lambda: fake
    yield fake
    clear_calendar_cache()


def sign_in(client, return_to="/quests/plan"):
    answer = client.post("/calendars/google/connect", json={"return_to": return_to})
    assert answer.status_code == 200
    state = parse_qs(urlsplit(answer.json()["url"]).query)["state"][0]
    return client.get(
        "/calendars/google/callback",
        params={"code": "c", "state": state},
        follow_redirects=False,
    )


def test_calendars_say_what_to_register_before_setup(client, monkeypatch):
    monkeypatch.delenv("ATLAS_GOOGLE_CLIENT_ID", raising=False)
    monkeypatch.delenv("ATLAS_GOOGLE_CLIENT_SECRET", raising=False)
    body = client.get("/calendars").json()
    assert body == {
        "configured": False,
        "account": None,
        "redirect_uri": "http://testserver/calendars/google/callback",
        "calendars": [],
    }
    assert client.post("/calendars/google/connect", json={}).status_code == 409


def test_sign_in_round_trip_lands_back_on_the_plan(client, google):
    answer = sign_in(client)
    assert answer.status_code == 303
    assert answer.headers["location"] == "/quests/plan?calendar=connected"
    body = client.get("/calendars").json()
    assert body["account"] == "me@example.com"
    assert "refresh" not in str(body)
    assert [c["name"] for c in body["calendars"]] == ["Me", "Family"]


def test_return_to_never_leaves_the_app(client, google):
    answer = sign_in(client, return_to="//evil.example/steal")
    assert answer.headers["location"] == "/quests/plan?calendar=connected"


def test_a_denied_or_stale_sign_in_says_why(client, google):
    denied = client.get(
        "/calendars/google/callback", params={"error": "access_denied"}, follow_redirects=False
    )
    assert denied.headers["location"] == "/quests/plan?calendar=error&reason=access_denied"
    stale = client.get(
        "/calendars/google/callback", params={"code": "c", "state": "x"}, follow_redirects=False
    )
    assert stale.headers["location"].startswith("/quests/plan?calendar=error&reason=")


def test_toggle_events_and_disconnect(client, google):
    sign_in(client)
    family = client.get("/calendars").json()["calendars"][1]
    toggled = client.patch(f"/calendars/{family['id']}", json={"visible": True})
    assert toggled.json()["visible"] is True
    events = client.get(
        "/calendars/events",
        params={"start": "2026-11-09T00:00:00Z", "end": "2026-11-16T00:00:00Z"},
    ).json()
    assert [(e["title"], e["all_day"]) for e in events["events"]] == [
        ("Birthday", True),
        ("Standup", False),
    ]
    assert client.post("/calendars/sync").status_code == 200
    assert client.delete("/calendars/google").status_code == 204
    assert client.get("/calendars").json()["account"] is None
    assert client.patch("/calendars/999", json={"visible": True}).status_code == 404
