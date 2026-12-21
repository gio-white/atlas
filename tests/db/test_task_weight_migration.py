"""Schema 20 turns relative task weights into percentages of their milestone or side quest."""

from datetime import UTC, datetime

from sqlmodel import Session, SQLModel, select

from atlas.db import CURRENT_SCHEMA_VERSION, create_engine_for, init_schema
from atlas.db.models import Chapter, Goal, Milestone, SchemaVersion, SideQuest, Task

AT = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)


def test_relative_task_weights_become_percentages(tmp_path):
    engine = create_engine_for(tmp_path / "old.db")
    SQLModel.metadata.create_all(engine)
    with Session(engine) as session:
        session.add(SchemaVersion(id=1, version=19))
        goal = Goal(title="Ship", created_at=AT, updated_at=AT)
        side = SideQuest(title="Taxes", created_at=AT, updated_at=AT)
        session.add_all([goal, side])
        session.flush()
        build = Milestone(title="Build", goal_id=goal.id, created_at=AT, updated_at=AT)
        session.add(build)
        session.flush()
        group = Chapter(title="Week one", milestone_id=build.id, created_at=AT, updated_at=AT)
        session.add(group)
        session.flush()

        def task(title: str, weight: float | None, **parent: int) -> None:
            session.add(
                Task(
                    title=title,
                    weight=weight,
                    organized_at=AT,
                    created_at=AT,
                    updated_at=AT,
                    **parent,
                )
            )

        task("A", 2.0, milestone_id=build.id)
        task("B", None, chapter_id=group.id)
        task("C", None, milestone_id=build.id)
        task("D", None, side_quest_id=side.id)
        task("E", None, side_quest_id=side.id)
        task("F", 5.0, goal_id=goal.id)
        session.commit()

    init_schema(engine)

    with Session(engine) as session:
        weights = {task.title: task.weight for task in session.exec(select(Task)).all()}
        assert weights == {"A": 50.0, "B": 25.0, "C": 25.0, "D": None, "E": None, "F": 5.0}
        assert session.get(SchemaVersion, 1).version == CURRENT_SCHEMA_VERSION
