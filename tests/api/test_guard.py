import pytest
from fastapi.testclient import TestClient

from atlas.api.app import create_app
from atlas.db import make_session_factory

NEW_TASK = {"title": "Water the plants"}


@pytest.fixture
def at(engine):
    """A client that reached Atlas at a given address."""

    def make(address: str) -> TestClient:
        app = create_app(session_factory=make_session_factory(engine))
        return TestClient(app, base_url=address)

    return make


@pytest.mark.parametrize(
    "address",
    [
        "http://localhost:8000",
        "http://127.0.0.1:8000",
        "http://100.101.102.103:8000",
        "https://laptop.tail1234.ts.net",
    ],
)
def test_atlas_answers_at_its_own_addresses(at, address):
    assert at(address).get("/tasks").status_code == 200


def test_atlas_answers_at_an_ipv6_address(client):
    # Given as the header: the test client cannot take such an address itself.
    assert client.get("/tasks", headers={"host": "[::1]:8000"}).status_code == 200


@pytest.mark.parametrize(
    "address", ["http://evil.example:8000", "http://localhost.evil.example", "http://ts.net"]
)
def test_a_site_that_points_its_name_at_this_computer_reads_nothing(at, address):
    answer = at(address).get("/export")

    assert answer.status_code == 403
    assert "ATLAS_ALLOWED_HOSTS" in answer.json()["detail"]


def test_a_name_you_allow_is_answered(at, monkeypatch):
    monkeypatch.setenv("ATLAS_ALLOWED_HOSTS", "atlas.home, Other.Home")

    assert at("http://atlas.home").get("/tasks").status_code == 200
    assert at("http://other.home").get("/tasks").status_code == 200


@pytest.mark.parametrize(
    "headers",
    [
        {"origin": "https://evil.example"},
        {"origin": "null"},
        {"origin": "http://localhost:3000"},
        {"origin": "http://["},
        {"sec-fetch-site": "cross-site"},
    ],
)
def test_another_site_cannot_change_anything(at, headers):
    client = at("http://localhost:8000")

    refused = client.post("/tasks", json=NEW_TASK, headers=headers)

    assert refused.status_code == 403
    assert client.get("/tasks").json() == []


@pytest.mark.parametrize(
    ("address", "headers"),
    [
        ("http://localhost:8000", {}),
        ("http://localhost:8000", {"origin": "http://localhost:8000"}),
        ("http://localhost:8000", {"origin": "http://127.0.0.1:5173"}),
        # `tailscale serve` takes https and passes the request on over http.
        ("http://laptop.tail1234.ts.net", {"origin": "https://laptop.tail1234.ts.net"}),
    ],
)
def test_the_app_and_programs_can_change_things(at, address, headers):
    assert at(address).post("/tasks", json=NEW_TASK, headers=headers).status_code == 201


def test_every_answer_carries_the_security_headers(client):
    for path in ("/tasks", "/tasks/999", "/nowhere"):
        headers = client.get(path).headers
        assert headers["x-content-type-options"] == "nosniff"
        assert headers["x-frame-options"] == "DENY"


def test_the_interactive_api_pages_are_off_unless_asked_for(client, engine, monkeypatch):
    assert client.get("/docs").status_code == 404
    monkeypatch.setenv("ATLAS_API_DOCS", "on")
    asked = TestClient(create_app(session_factory=make_session_factory(engine)))
    assert "swagger" in asked.get("/docs").text.lower()
