import uvicorn
from fastapi import BackgroundTasks
from fastapi.testclient import TestClient
from sqlmodel import select

from atlas.api.app import UVICORN_HOST, create_app, main
from atlas.api.deps import SessionDep
from atlas.db import init_db, make_session_factory

IMPLEMENTED_PATHS = frozenset(
    {
        "/entries",
        "/entries/{entry_id}",
        "/metrics",
        "/metrics/{slug}",
        "/metrics/{slug}/archive",
        "/habits",
        "/habits/{slug}",
        "/habits/{slug}/days/{day}",
        "/habits/{slug}/days/{day}/note",
        "/habits/{slug}/flag",
        "/habits/{slug}/archive",
        "/habits/{slug}/restore",
        "/freezes",
        "/freezes/{freeze_id}",
        "/screen/view",
        "/sleep/view",
        "/sleep/sessions",
        "/sleep/sessions/{session_id}",
        "/screen/dashboard",
        "/screen/daily",
        "/screen/categories",
        "/screen/categories/{slug}",
        "/screen/apps",
        "/screen/apps/{slug}",
        "/screen/budgets",
        "/screen/budgets/{slug}",
        "/screen/devices",
        "/screen/devices/{slug}",
        "/screen/sessions",
        "/screen/sessions/{session_id}",
        "/ambitions",
        "/ambitions/{item_id}",
        "/ambitions/{item_id}/complete",
        "/ambitions/{item_id}/reopen",
        "/goals",
        "/goals/{item_id}",
        "/goals/{item_id}/complete",
        "/goals/{item_id}/reopen",
        "/milestones",
        "/milestones/{item_id}",
        "/milestones/{item_id}/complete",
        "/milestones/{item_id}/task-weights",
        "/milestones/{item_id}/reopen",
        "/side-quests",
        "/side-quests/{item_id}",
        "/side-quests/{item_id}/complete",
        "/side-quests/{item_id}/task-weights",
        "/side-quests/{item_id}/reopen",
        "/chapters",
        "/chapters/{item_id}",
        "/tasks",
        "/tasks/{task_id}",
        "/tasks/{task_id}/organize",
        "/tasks/{task_id}/promote",
        "/time-blocks",
        "/time-blocks/{block_id}",
        "/time-blocks/{block_id}/complete",
        "/time-blocks/{block_id}/cancel",
        "/time-blocks/{block_id}/miss",
        "/time-blocks/{block_id}/reopen",
        "/time-blocks/{block_id}/reschedule",
        "/challenge-catalog",
        "/challenge-catalog/{key}/join",
        "/challenges",
        "/challenges/{challenge_id}",
        "/challenges/{challenge_id}/abandon",
        "/views/challenges",
        "/calendars",
        "/calendars/{calendar_id}",
        "/calendars/sync",
        "/calendars/events",
        "/calendars/google/connect",
        "/calendars/google/sessions",
        "/calendars/google/callback",
        "/calendars/google",
        "/captures",
        "/captures/{capture_id}",
        "/captures/voice",
        "/captures/convert-waiting",
        "/captures/warm",
        "/captures/{capture_id}/audio",
        "/captures/{capture_id}/retry",
        "/captures/{capture_id}/approve-all",
        "/captures/{capture_id}/discard",
        "/capture-items/{item_id}",
        "/capture-items/{item_id}/approve",
        "/capture-items/{item_id}/discard",
        "/capture-items/{item_id}/undo",
        "/notes",
        "/phone",
        "/phone/deliveries",
        "/phone/keys",
        "/phone/keys/{key_id}",
        "/phone/history",
        "/phone/other-data",
        "/notes/{note_id}",
        "/habits/{slug}/supports",
        "/habits/{slug}/supports/{kind}/{item_id}",
        "/ambitions/{item_id}/habits",
        "/goals/{item_id}/habits",
        "/milestones/{item_id}/habits",
        "/side-quests/{item_id}/habits",
        "/chapters/{item_id}/habits",
        "/tasks/{task_id}/habits",
        "/views/main-quests",
        "/views/pinned-goals",
        "/goals/pinned",
        "/views/quest-map",
        "/views/ambitions/{ambition_id}",
        "/views/goals/{goal_id}",
        "/views/side-quests",
        "/views/side-quests/{side_quest_id}",
        "/views/inbox",
        "/views/today",
        "/views/days",
        "/views/days/{day}",
        "/views/home",
        "/views/week-so-far",
        "/views/this-week",
        "/views/habits/day",
        "/views/habits/week",
        "/views/habits/month",
        "/views/habit/{slug}",
        "/views/plan",
        "/journal",
        "/library/dashboard",
        "/library/topics",
        "/library/topics/{slug}",
        "/library/titles",
        "/library/lookup",
        "/library/titles/from-link",
        "/library/titles/{slug}",
        "/library/titles/{slug}/image",
        "/export",
        "/import",
    }
)


def test_openapi_lists_the_implemented_paths(client):
    response = client.get("/openapi.json")

    assert response.status_code == 200
    paths = response.json()["paths"]
    missing = sorted(IMPLEMENTED_PATHS - paths.keys())
    assert missing == []
    extra = sorted(path for path in paths if path not in IMPLEMENTED_PATHS)
    assert extra == []


def test_uvicorn_entrypoint_binds_localhost(monkeypatch):
    called: dict[str, object] = {}

    def fake_run(*args, **kwargs):
        called["args"] = args
        called.update(kwargs)

    monkeypatch.setattr(uvicorn, "run", fake_run)
    main()

    assert called["host"] == UVICORN_HOST == "127.0.0.1"
    assert called["port"] == 8000


TAKES_TURNS = (
    "/views/",
    "/screen/view",
    "/screen/dashboard",
    "/screen/daily",
    "/sleep/view",
    "/library/dashboard",
)


def test_computed_views_take_turns_and_writes_never_wait():
    from fastapi.routing import APIRoute

    from atlas.api.app import create_app
    from atlas.api.deps import compute_turn
    from atlas.db import create_memory_engine, init_schema, make_session_factory

    engine = create_memory_engine()
    init_schema(engine)
    app = create_app(session_factory=make_session_factory(engine))
    for route in app.routes:
        if not isinstance(route, APIRoute):
            continue
        waits = any(dep.call is compute_turn for dep in route.dependant.dependencies)
        computed = route.methods == {"GET"} and route.path.startswith(TAKES_TURNS)
        assert waits == computed, route.path


def test_a_number_the_database_cannot_hold_is_refused(client):
    assert client.get(f"/captures/{10**30}").status_code == 400
    assert client.delete(f"/entries/{10**30}").status_code == 400


def test_a_day_far_out_of_range_is_refused(client):
    for day in ("0202-12-24", "9999-12-31"):
        assert client.get(f"/views/habits/week?as_of={day}").status_code == 422
        assert client.get(f"/library/dashboard?as_of={day}").status_code == 422
        assert client.get(f"/views/pinned-goals?as_of={day}").status_code == 422


def test_a_task_keeps_its_priority_when_none_is_sent(client):
    task = client.post("/tasks", json={"title": "Water the plants", "priority": "high"}).json()

    changed = client.patch(f"/tasks/{task['id']}", json={"priority": None, "position": None})

    assert changed.status_code == 200, changed.text
    assert changed.json()["priority"] == "high"


def test_a_request_gives_its_session_back_before_its_background_work(tmp_path):
    """A capture waiting its turn once kept its request's database connection; enough of them
    left none, and Atlas stopped answering."""
    engine = init_db(tmp_path / "atlas.db")
    open_now = []
    app = create_app(session_factory=make_session_factory(engine))

    @app.post("/probe")
    def probe(session: SessionDep, tasks: BackgroundTasks) -> int:
        tasks.add_task(lambda: open_now.append(engine.pool.checkedout()))
        return session.exec(select(1)).one()

    assert TestClient(app).post("/probe").json() == 1
    assert open_now == [0]
