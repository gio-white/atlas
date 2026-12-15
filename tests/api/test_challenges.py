"""Challenge endpoints."""

import pytest


@pytest.fixture(autouse=True)
def utc(monkeypatch):
    monkeypatch.setenv("ATLAS_TZ", "UTC")


def test_catalog_lists_entries_with_tiers(client):
    response = client.get("/challenge-catalog")
    assert response.status_code == 200
    entry = next(item for item in response.json() if item["key"] == "early-riser")
    assert entry["author"] == "Atlas"
    assert entry["tiers"][0] == {"tier": "bronze", "threshold": 70}
    assert entry["habits"][0]["source"] == "wake_time"
    assert entry["joined"] is None


def test_join_then_view_then_abandon(client):
    joined = client.post(
        "/challenge-catalog/thousand-pushups/join",
        json={"starts_on": "2026-11-02", "reward": "Massage"},
    )
    assert joined.status_code == 201
    body = joined.json()
    assert body["totals"][0]["metric"] == "pushups"
    assert body["tiers"][-1] == {"tier": "gold", "threshold": 100}

    client.post("/entries", json={"metric": "pushups", "value": 500, "occurred_on": "2026-11-03"})
    view = client.get("/views/challenges", params={"as_of": "2026-11-04"}).json()
    (challenge,) = view["challenges"]
    assert challenge["state"] == "running"
    assert challenge["completion"] == pytest.approx(0.5)
    assert challenge["tier"] == "bronze"

    assert client.post(f"/challenges/{body['id']}/abandon").status_code == 409


def test_create_own_and_patch(client):
    created = client.post(
        "/challenges",
        json={
            "title": "Focus fortnight",
            "badge": "target",
            "difficulty": "hard",
            "tiers": [60, 100],
            "starts_on": "2099-01-01",
            "ends_on": "2099-01-14",
            "new_habits": [{"name": "Stretch", "rule": {"frequency": "every_day"}}],
            "totals": [{"kind": "session_minutes", "label": "Focus", "target": 600}],
        },
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["author"] is None
    assert body["state"] == "upcoming"
    assert body["locked"] is False
    patched = client.patch(f"/challenges/{body['id']}", json={"tiers": [50, 75, 100]})
    assert [tier["tier"] for tier in patched.json()["tiers"]] == ["bronze", "silver", "gold"]
    assert client.delete(f"/challenges/{body['id']}").status_code == 204
    assert client.get(f"/challenges/{body['id']}").status_code == 404


def test_bad_tiers_are_refused(client):
    response = client.post(
        "/challenges",
        json={
            "title": "X",
            "tiers": [90, 80],
            "starts_on": "2099-01-01",
            "ends_on": "2099-01-02",
            "totals": [{"kind": "session_minutes", "label": "Focus", "target": 60}],
        },
    )
    assert response.status_code == 400
