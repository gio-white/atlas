"""Schema 15 adds `screen_device.complete_through` to files made before it."""

from datetime import date

import pytest
from sqlalchemy import inspect, text
from sqlmodel import Session, SQLModel, select

from atlas.db import create_engine_for, init_schema
from atlas.db.models import ScreenDevice

V14_SCREEN_DEVICE = """CREATE TABLE screen_device (id INTEGER NOT NULL, slug VARCHAR NOT NULL,
 name VARCHAR NOT NULL, archived_at DATETIME, PRIMARY KEY (id))"""


def _database_without_complete_through(path, version: int):
    """Today's schema with `screen_device` as schema 14 had it, stamped `version`."""
    engine = create_engine_for(path)
    SQLModel.metadata.create_all(engine)
    with engine.begin() as connection:
        connection.execute(text("PRAGMA foreign_keys=OFF"))
        connection.execute(text("DROP TABLE screen_device"))
        connection.execute(text(V14_SCREEN_DEVICE))
        connection.execute(
            text("CREATE UNIQUE INDEX ix_screen_device_slug ON screen_device (slug)")
        )
        connection.execute(
            text("INSERT INTO screen_device (id, slug, name) VALUES (1, 'iphone', 'iPhone')")
        )
        connection.execute(text(f"INSERT INTO schema_version (id, version) VALUES (1, {version})"))
    return engine


# 15 covers files that an earlier schema 15 migration stamped without adding the column.
@pytest.mark.parametrize("version", [14, 15])
def test_complete_through_is_added_and_devices_kept(tmp_path, version):
    engine = _database_without_complete_through(tmp_path / "old.db", version)
    init_schema(engine, today=date(2026, 8, 14))
    init_schema(engine, today=date(2026, 8, 14))

    columns = {column["name"] for column in inspect(engine).get_columns("screen_device")}
    assert "complete_through" in columns
    with Session(engine) as session:
        device = session.exec(select(ScreenDevice)).one()
    assert (device.slug, device.complete_through) == ("iphone", None)
