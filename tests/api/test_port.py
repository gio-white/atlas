from atlas.db import CURRENT_SCHEMA_VERSION


def test_export_and_import_round_trip(client, seed_health):
    client.post(
        "/habits",
        json={
            "slug": "pushups-daily",
            "metric": "pushups",
            "period": "day",
            "target_value": 1,
            "comparator": "at_least",
            "active_from": "2026-08-01",
        },
    )
    logged = client.post(
        "/entries",
        json={"metric": "pushups", "value": 40, "occurred_on": "2026-08-10"},
    )
    assert logged.status_code == 201

    exported = client.get("/export")
    assert exported.status_code == 200
    payload = exported.json()
    assert payload["schema_version"] == CURRENT_SCHEMA_VERSION
    assert "areas" not in payload
    assert {metric["slug"] for metric in payload["metrics"]} == {
        "meditated",
        "pushups",
        "weight",
    }

    replaced = client.post("/import", params={"replace": True}, json=payload)
    assert replaced.status_code == 200
    assert replaced.json()["ignored_sections"] == []

    again = client.get("/export")
    assert again.status_code == 200
    restored = again.json()
    assert restored["metrics"] == payload["metrics"]
    assert restored["habits"] == payload["habits"]
    assert restored["screen_categories"] == []
    assert restored["screen_apps"] == []
    assert restored["screen_budgets"] == []
    assert restored["library_topics"] == []
    assert restored["library_titles"] == []
    assert len(restored["entries"]) == len(payload["entries"])


def test_a_damaged_file_is_refused_and_changes_nothing(client, seed_health):
    good = client.get("/export").json()
    damaged = [
        {**good, "metrics": "pushups"},
        {**good, "metrics": [{"slug": "a", "name": "A", "value_type": "colour"}]},
        {**good, "entries": [{"metric": "pushups", "occurred_on": "yesterday", "value_num": 1}]},
        {**good, "habits": [None]},
    ]
    for payload in damaged:
        refused = client.post("/import?replace=true", json=payload)
        assert refused.status_code == 400, refused.text
    assert client.get("/export").json() == good


def _title(**fields):
    return {
        "schema_version": 22,
        "library_titles": [{"slug": "dune", "name": "Dune", "kind": "book", **fields}],
    }


def test_an_import_cannot_bring_in_code_as_a_link_or_a_poster(client):
    for fields in (
        {"link": "javascript:alert(1)"},
        {"image_url": "javascript:alert(1)"},
        {"image_base64": "PGh0bWw+", "image_media_type": "text/html"},
    ):
        refused = client.post("/import", json=_title(**fields))
        assert refused.status_code == 400, refused.text
    assert client.get("/library/titles").json() == []
