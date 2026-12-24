from pathlib import Path

DELIVERY = (Path(__file__).parents[1] / "fixtures" / "phone" / "delivery.json").read_bytes()


def make_key(client) -> tuple[int, dict[str, str]]:
    made = client.post("/phone/keys", json={"name": "iPhone"}).json()
    return made["id"], {"Authorization": f"Bearer {made['key']}"}


def test_a_delivery_needs_the_key(client):
    key_id, headers = make_key(client)
    for wrong in ({}, {"Authorization": "Bearer nope"}, {"Authorization": "Basic nope"}):
        assert client.post("/phone/deliveries", content=DELIVERY, headers=wrong).status_code == 401
    # Shortcuts sends text as a file, so the content type is not checked.
    headers["content-type"] = "text/plain"
    response = client.post("/phone/deliveries", content=DELIVERY, headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()["counts"]["nights"] == 1

    status = client.get("/phone").json()
    assert status["last_delivery"]["sender"] == "Shortcut"
    assert status["keys"][0]["last_used_at"] is not None
    assert "key" not in status["keys"][0]

    assert client.delete(f"/phone/keys/{key_id}").status_code == 204
    assert client.delete(f"/phone/keys/{key_id}").status_code == 404
    assert client.post("/phone/deliveries", content=DELIVERY, headers=headers).status_code == 401


def test_bad_and_oversized_bodies(client, monkeypatch):
    _, headers = make_key(client)
    assert client.post("/phone/deliveries", content=b"{", headers=headers).status_code == 400
    monkeypatch.setattr("atlas.api.routers.phone.DELIVERY_LIMIT", 10)
    assert client.post("/phone/deliveries", content=DELIVERY, headers=headers).status_code == 413


def test_history_that_is_not_an_export(client):
    response = client.post("/phone/history?save=true", content=b"hello")
    assert response.status_code == 400
    assert "Health export" in response.json()["detail"]


def test_other_data_can_be_removed(client):
    body = {"started_at": "2026-12-01T22:00:00Z", "ended_at": "2026-12-02T06:00:00Z"}
    assert client.post("/sleep/sessions", json=body).status_code == 201
    assert client.get("/phone").json()["other_nights"] == 1
    assert client.delete("/phone/other-data").status_code == 204
    assert client.get("/phone").json()["other_nights"] == 0
