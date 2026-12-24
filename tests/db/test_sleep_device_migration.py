"""Schema 24 adds `sleep_session.device` to files that already have nights."""

from sqlalchemy import text
from sqlmodel import Session, select

from atlas.db import CURRENT_SCHEMA_VERSION, SleepSession, create_memory_engine, init_schema


def test_device_is_added_to_an_older_file_and_nights_stay():
    engine = create_memory_engine()
    init_schema(engine)
    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE sleep_session DROP COLUMN device"))
        connection.execute(
            text(
                "INSERT INTO sleep_session (started_at, ended_at, occurred_on, source, created_at)"
                " VALUES ('2026-12-01 22:00:00', '2026-12-02 06:00:00', '2026-12-02', 'API',"
                " '2026-12-02 07:00:00')"
            )
        )
        connection.execute(text("UPDATE schema_version SET version = 22"))
    init_schema(engine)
    init_schema(engine)
    with Session(engine) as session:
        assert session.exec(select(SleepSession)).one().device is None
    with engine.connect() as connection:
        version = connection.execute(text("SELECT version FROM schema_version")).scalar()
    assert version == CURRENT_SCHEMA_VERSION
