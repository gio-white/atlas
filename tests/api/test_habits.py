EVERY_DAY = {"frequency": "every_day"}


def _create(client, name="Morning pushups", rule=None, **fields):
    body = {"name": name, "rule": rule or EVERY_DAY, "first_day": "2026-08-01", **fields}
    response = client.post("/habits", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def test_create_and_read_a_manual_habit(client):
    created = _create(
        client,
        rule={"frequency": "specific_days", "weekdays": [5, 1]},
        time_of_day="morning",
    )

    assert created["slug"] == "morning-pushups"
    assert created["time_of_day"] == "morning"
    assert created["first_day"] == "2026-08-01"
    assert created["archived_at"] is None
    rule = created["rule"]
    assert (rule["frequency"], rule["weekdays"], rule["check"]) == (
        "specific_days",
        [1, 5],
        "manual",
    )
    assert rule["starts_on"] == "2026-08-01"

    assert client.get("/habits/morning-pushups").json() == created
    assert [habit["slug"] for habit in client.get("/habits").json()] == ["morning-pushups"]


def test_a_data_habit_takes_the_source_defaults_and_names_its_app(client):
    client.post("/screen/categories", json={"slug": "social", "judgment": "waste"})
    client.post(
        "/screen/apps", json={"slug": "instagram", "category": "social", "name": "Instagram"}
    )

    wake = _create(
        client,
        "Wake up early",
        rule={"frequency": "every_day", "check": "data", "source": "wake_time"},
    )
    insta = _create(
        client,
        "Instagram short",
        rule={
            "frequency": "every_day",
            "check": "data",
            "source": "screen_app",
            "source_ref": "instagram",
        },
    )

    assert (wake["rule"]["threshold"], wake["rule"]["value"]) == ("before", 420)
    assert insta["rule"]["source_ref_name"] == "Instagram"
    assert (insta["rule"]["threshold"], insta["rule"]["value"]) == ("at_most", 30)


def test_a_rule_that_does_not_fit_is_refused(client):
    response = client.post(
        "/habits", json={"name": "Run", "rule": {"frequency": "times_a_week", "times": 9}}
    )
    assert response.status_code == 400
    assert "times must be 1 to 7" in response.json()["detail"]


def test_patch_changes_the_rule_from_today_or_for_all_days(client):
    _create(client)

    renamed = client.patch("/habits/morning-pushups", json={"name": "Pushups"})
    assert renamed.json()["name"] == "Pushups"

    changed = client.patch(
        "/habits/morning-pushups",
        json={"rule": {"frequency": "times_a_week", "times": 3}, "apply": "all_days"},
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["rule"]["times"] == 3
    assert changed.json()["rule"]["starts_on"] == "2026-08-01"


def test_a_day_is_ticked_and_unticked(client):
    _create(client)

    done = client.put("/habits/morning-pushups/days/2026-08-12", json={"result": "done"})
    assert done.status_code == 200, done.text
    assert done.json() == {"day": "2026-08-12", "result": "done"}

    not_done = client.put("/habits/morning-pushups/days/2026-08-12", json={"result": "not_done"})
    assert not_done.json() == {"day": "2026-08-12", "result": None}

    client.put("/habits/morning-pushups/days/2026-08-13", json={"result": "done"})
    assert client.delete("/habits/morning-pushups/days/2026-08-13").status_code == 204

    early = client.put("/habits/morning-pushups/days/2026-07-31", json={"result": "done"})
    assert early.status_code == 400


def test_archive_restore_and_delete(client):
    _create(client)

    archived = client.post("/habits/morning-pushups/archive")
    assert archived.json()["archived_at"] is not None
    assert client.get("/habits", params={"include_archived": False}).json() == []

    restored = client.post("/habits/morning-pushups/restore")
    assert restored.json()["archived_at"] is None

    assert client.delete("/habits/morning-pushups").status_code == 204
    missing = client.get("/habits/morning-pushups")
    assert missing.status_code == 404
    assert "habit" in missing.json()["detail"]


def test_freezes_for_one_habit_or_all(client):
    _create(client)

    one = client.post(
        "/freezes", json={"habit": "morning-pushups", "start_on": "2026-08-05", "reason": "Sick"}
    )
    assert one.status_code == 201, one.text
    assert one.json()["end_on"] == "2026-08-05"
    every = client.post(
        "/freezes", json={"start_on": "2026-08-10", "end_on": "2026-08-12", "reason": "Holiday"}
    )
    assert every.json()["habit"] is None

    listed = client.get("/freezes", params={"habit": "morning-pushups"}).json()
    assert [row["reason"] for row in listed] == ["Holiday", "Sick"]

    assert client.delete(f"/freezes/{one.json()['id']}").status_code == 204
    assert [row["reason"] for row in client.get("/freezes").json()] == ["Holiday"]
    assert client.delete(f"/freezes/{one.json()['id']}").status_code == 404


def test_the_day_week_and_habit_views(client):
    _create(client, rule={"frequency": "times_a_week", "times": 2}, first_day="2026-11-09")
    client.put("/habits/morning-pushups/days/2026-11-10", json={"result": "done"})

    day = client.get("/views/habits/day", params={"as_of": "2026-11-12"}).json()
    assert (day["day"], day["done"], day["total"]) == ("2026-11-12", 0, 1)
    assert [count["day"] for count in day["week"]][0] == "2026-11-09"
    (row,) = day["rows"]
    assert row["habit"]["slug"] == "morning-pushups"
    assert row["result"] == {"day": "2026-11-12", "status": "open", "reason": None, "value": None}
    assert row["progress"] == {"period": "week", "done": 1, "target": 2}
    assert row["streak"] == {"count": 0, "period": "week"}

    week = client.get("/views/habits/week", params={"as_of": "2026-11-12"}).json()
    statuses = [day["status"] for day in week["rows"][0]["days"]]
    assert statuses == ["blank", "done", "blank", "open", "upcoming", "upcoming", "upcoming"]
    assert week["kept"] == {"done": 1, "target": 2, "share": 0.5}

    detail = client.get("/views/habit/morning-pushups", params={"as_of": "2026-11-12"}).json()
    assert detail["history"][0]["state"] == "running"
    assert detail["kept_last_4_weeks"] == {"done": 0, "target": 0, "share": None}
    assert client.get("/views/habit/nope").status_code == 404


def test_the_old_habit_api_is_gone():
    """Habits brief §11: kinds, skips, pauses, Log value, the board, and the grid left the API.
    A GET on these paths now falls through to the SPA like any unknown path."""
    from atlas.api.app import create_app

    paths = set(create_app(session_factory=lambda: None).openapi()["paths"])
    for removed in (
        "/views/habits",
        "/views/habits/grid",
        "/habits/{slug}/status",
        "/habits/{slug}/detail",
        "/habits/{slug}/checkins",
        "/habits/{slug}/checkins/last",
        "/habits/{slug}/breaks",
    ):
        assert removed not in paths
    assert "/views/habits/day" in paths


def test_flag_a_habit_then_clear_it(client):
    created = _create(client)
    assert created["flag"] is None

    flagged = client.put("/habits/morning-pushups/flag", json={"flag": "priority"})
    assert flagged.status_code == 200, flagged.text
    assert flagged.json()["flag"] == "priority"
    assert client.get("/habits/morning-pushups").json()["flag"] == "priority"

    assert client.put("/habits/morning-pushups/flag", json={"flag": "watch"}).json()["flag"] == (
        "watch"
    )
    cleared = client.delete("/habits/morning-pushups/flag")
    assert cleared.status_code == 200
    assert cleared.json()["flag"] is None


def test_an_unknown_flag_is_refused(client):
    _create(client)
    assert client.put("/habits/morning-pushups/flag", json={"flag": "urgent"}).status_code == 422
    assert client.put("/habits/nope/flag", json={"flag": "priority"}).status_code == 404


def test_a_day_note_is_written_read_on_the_habit_page_and_removed(client):
    _create(client)

    written = client.put("/habits/morning-pushups/days/2026-08-03/note", json={"text": "short set"})
    assert written.status_code == 200, written.text
    assert written.json()["text"] == "short set"

    detail = client.get(
        "/views/habit/morning-pushups", params={"as_of": "2026-08-10", "days": 28}
    ).json()
    assert len(detail["recent"]) == 10
    assert [(note["day"], note["text"]) for note in detail["notes"]] == [
        ("2026-08-03", "short set")
    ]

    assert client.delete("/habits/morning-pushups/days/2026-08-03/note").status_code == 204
    detail = client.get("/views/habit/morning-pushups", params={"as_of": "2026-08-10"}).json()
    assert detail["notes"] == []
    assert (
        client.put("/habits/morning-pushups/days/2099-01-01/note", json={"text": "x"}).status_code
        == 400
    )
