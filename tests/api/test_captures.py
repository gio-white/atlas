from datetime import date

import pytest

from atlas.api.routers.captures import get_capture_options
from atlas.services.capture import CaptureOptions

TODAY = date(2026, 12, 10)


@pytest.fixture
def rules_client(client):
    client.app.dependency_overrides[get_capture_options] = lambda: CaptureOptions(today=TODAY)
    return client


def test_capture_flow(rules_client):
    client = rules_client
    side = client.post("/side-quests", json={"title": "Tax declaration"}).json()
    created = client.post(
        "/captures",
        json={
            "text": "send the tax documents by friday. Note: ask about deductions",
            "occurred_on": "2026-12-10",
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["status"] == "parsing"
    capture_id = created.json()["id"]

    view = client.get(f"/captures/{capture_id}").json()
    assert view["status"] == "ready"
    task, note = view["items"]
    assert task["kind"] == "task"
    assert task["place"] == {
        "kind": "side_quest",
        "key": str(side["id"]),
        "label": "Tax declaration",
        "score": None,
    }
    assert task["due_on"] == "2026-12-11"
    assert note["state"] == "auto_filed"

    patched = client.patch(f"/capture-items/{task['id']}", json={"title": "Send tax documents"})
    assert patched.status_code == 200
    assert patched.json()["items"][0]["corrections"] == ["title"]

    approved = client.post(f"/capture-items/{task['id']}/approve").json()
    assert approved["items"][0]["state"] == "approved"
    assert approved["needs_review"] is False
    assert client.get("/captures").json() == []
    assert len(client.get("/captures", params={"include_done": True}).json()) == 1

    notes = client.get("/notes", params={"linked": False}).json()
    assert notes[0]["text"] == "Ask about deductions."
    undone = client.post(f"/capture-items/{note['id']}/undo").json()
    assert undone["items"][1]["state"] == "proposed"
    assert client.get("/notes").json() == []


def test_errors(rules_client):
    client = rules_client
    assert client.post("/captures", json={"text": "  "}).status_code == 400
    assert client.get("/captures/99").status_code == 404
    created = client.post("/captures", json={"text": "Buy milk"}).json()
    item = client.get(f"/captures/{created['id']}").json()["items"][0]
    client.post(f"/capture-items/{item['id']}/discard")
    assert client.post(f"/capture-items/{item['id']}/approve").status_code == 409
    retried = client.post(f"/captures/{created['id']}/retry", json={"text": "Buy bread"})
    assert retried.status_code == 200
    items = client.get(f"/captures/{created['id']}").json()["items"]
    assert [i["title"] for i in items] == ["Buy milk", "Buy bread"]
    done = client.post(f"/captures/{created['id']}/approve-all").json()
    assert done["items"][1]["state"] == "approved"
    assert client.post(f"/captures/{created['id']}/discard").status_code == 200


def test_notes_crud(client):
    goal = client.post("/goals", json={"title": "Move to Copenhagen"}).json()
    created = client.post(
        "/notes", json={"text": "Harbour flats", "link_kind": "goal", "link_id": goal["id"]}
    )
    assert created.status_code == 201, created.text
    note = created.json()
    assert note["link"]["label"] == "Move to Copenhagen"
    listed = client.get("/notes", params={"link_kind": "goal", "link_id": goal["id"]}).json()
    assert [n["id"] for n in listed] == [note["id"]]
    unlinked = client.patch(
        f"/notes/{note['id']}", json={"link_kind": None, "link_id": None}
    ).json()
    assert unlinked["link"] is None
    assert (
        client.post("/notes", json={"text": "x", "link_kind": "goal", "link_id": 999}).status_code
        == 400
    )
    assert client.delete(f"/notes/{note['id']}").status_code == 204
    assert client.delete(f"/notes/{note['id']}").status_code == 404
