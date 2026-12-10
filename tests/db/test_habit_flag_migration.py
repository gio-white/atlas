"""Schema 16 adds `habit.flag` to files made before it."""

from datetime import date

from sqlalchemy import inspect, text
from sqlmodel import Session, SQLModel, select

from atlas.db import CURRENT_SCHEMA_VERSION, create_engine_for, init_schema
from atlas.db.models import Habit, SchemaVersion


def test_flag_is_added_and_habits_kept(tmp_path):
    engine = create_engine_for(tmp_path / "old.db")
    SQLModel.metadata.create_all(engine)
    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE habit DROP COLUMN flag"))
        connection.execute(
            text(
                "INSERT INTO habit (id, slug, name, time_of_day, first_day, created_at)"
                " VALUES (1, 'read', 'Read', 'ANYTIME', '2026-08-01', '2026-08-01 08:00:00')"
            )
        )
        connection.execute(text("INSERT INTO schema_version (id, version) VALUES (1, 15)"))

    init_schema(engine, today=date(2026, 12, 9))
    init_schema(engine, today=date(2026, 12, 9))

    columns = {column["name"] for column in inspect(engine).get_columns("habit")}
    assert "flag" in columns
    with Session(engine) as session:
        habit = session.exec(select(Habit)).one()
        assert (habit.slug, habit.flag) == ("read", None)
        assert session.get(SchemaVersion, 1).version == CURRENT_SCHEMA_VERSION == 18
