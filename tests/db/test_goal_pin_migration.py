"""Schema 23 adds `goal.pin_rank` to files made before it."""

from sqlalchemy import inspect, text
from sqlmodel import Session, SQLModel, select

from atlas.db import CURRENT_SCHEMA_VERSION, create_engine_for, init_schema
from atlas.db.models import Goal, SchemaVersion


def test_pin_rank_is_added_and_goals_kept(tmp_path):
    engine = create_engine_for(tmp_path / "old.db")
    SQLModel.metadata.create_all(engine)
    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE goal DROP COLUMN pin_rank"))
        connection.execute(
            text(
                "INSERT INTO goal (id, title, status, position, created_at, updated_at)"
                " VALUES (1, 'Ship', 'ACTIVE', 0, '2026-08-01 08:00:00', '2026-08-01 08:00:00')"
            )
        )
        connection.execute(text("INSERT INTO schema_version (id, version) VALUES (1, 22)"))

    init_schema(engine)
    init_schema(engine)

    assert "pin_rank" in {column["name"] for column in inspect(engine).get_columns("goal")}
    with Session(engine) as session:
        goal = session.exec(select(Goal)).one()
        assert (goal.title, goal.pin_rank) == ("Ship", None)
        assert session.get(SchemaVersion, 1).version == CURRENT_SCHEMA_VERSION == 23
