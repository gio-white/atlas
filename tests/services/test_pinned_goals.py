"""The goals pinned to Home: which ones show, and what each says about its road."""

from datetime import UTC, date, datetime, timedelta

import pytest
from sqlmodel import select

from atlas.db.models import Goal
from atlas.domain import ParentKind, TaskStatus
from atlas.domain.quests import QuestKind
from atlas.services import NotFoundError, ValidationError
from atlas.services.quest_views import pinned_goals_view
from atlas.services.quests import (
    complete_container,
    create_container,
    create_task,
    pin_goals,
    update_task,
)
from atlas.services.time_blocks import complete_time_block, create_time_block

# A Thursday; its week begins on Monday 9 November.
NOW = datetime(2026, 11, 12, 12, 0, tzinfo=UTC)
TODAY = date(2026, 11, 12)
START = NOW - timedelta(days=28)
G = QuestKind.GOAL


def goal(session, title: str, **fields):
    return create_container(session, G, {"title": title, **fields}, now=START)


def task(session, parent, title: str):
    return create_task(
        session, title=title, parent_kind=ParentKind.GOAL, parent_id=parent.id, now=START
    )


def view(session):
    return pinned_goals_view(session, as_of=TODAY, now=NOW)


def shown(session) -> list[str]:
    return [item.goal.title for item in view(session).pinned]


def test_the_first_active_goals_show_until_you_pin_some(session):
    goals = [goal(session, f"Goal {n}") for n in range(1, 6)]
    first = view(session)
    assert not first.chosen
    assert [item.goal.title for item in first.pinned] == ["Goal 1", "Goal 2", "Goal 3"]
    assert [item.title for item in first.others] == ["Goal 4", "Goal 5"]

    pin_goals(session, [goals[4].id, goals[1].id])
    assert view(session).chosen
    assert shown(session) == ["Goal 5", "Goal 2"]

    pin_goals(session, [goals[1].id])
    assert shown(session) == ["Goal 2"]
    assert [row.pin_rank for row in session.exec(select(Goal)).all()] == [None, 1, None, None, None]


def test_a_finished_goal_leaves_its_place(session):
    first, second = goal(session, "One"), goal(session, "Two")
    pin_goals(session, [first.id, second.id])
    complete_container(session, G, first.id, override=True, now=NOW)
    assert shown(session) == ["Two"]


def test_pins_are_checked_before_any_changes(session):
    goals = [goal(session, f"Goal {n}") for n in range(1, 5)]
    pin_goals(session, [goals[0].id])
    complete_container(session, G, goals[3].id, override=True, now=NOW)
    for ids, error in [
        ([item.id for item in goals], ValidationError),
        ([goals[1].id, goals[1].id], ValidationError),
        ([goals[1].id, goals[3].id], ValidationError),
        ([goals[1].id, 999], NotFoundError),
    ]:
        with pytest.raises(error):
            pin_goals(session, ids)
    session.expire_all()
    assert [row.pin_rank for row in session.exec(select(Goal)).all()] == [1, None, None, None]


def test_a_pinned_goal_tells_its_road(session):
    ambition = create_container(session, QuestKind.AMBITION, {"title": "Engineer"}, now=START)
    target = goal(session, "Ship", ambition_id=ambition.id, due_on=date(2027, 1, 31))
    tasks = [task(session, target, f"Step {n}") for n in range(4)]
    last_week = NOW - timedelta(days=7)
    update_task(session, tasks[0].id, {"status": TaskStatus.COMPLETED}, now=last_week)
    update_task(session, tasks[1].id, {"status": TaskStatus.COMPLETED}, now=NOW)

    def block(start: datetime, minutes: int):
        end = start + timedelta(minutes=minutes)
        return create_time_block(
            session, task_id=tasks[2].id, start_at=start, end_at=end, now=start - timedelta(days=1)
        )

    old = block(last_week, 90)
    complete_time_block(session, old.id, now=last_week + timedelta(hours=2))
    done = block(NOW - timedelta(days=2), 60)
    complete_time_block(session, done.id, now=NOW - timedelta(days=1))
    block(NOW + timedelta(days=1), 30)

    [item] = view(session).pinned
    assert item.goal.progress == 0.5
    assert item.gained == pytest.approx(0.25)
    assert item.next_adds == pytest.approx(0.25)
    assert (item.done_minutes, item.planned_minutes) == (60, 90)
    assert [week.minutes for week in item.weeks] == [0, 0, 0, 0, 90, 60]
    assert item.weeks[-1].start == date(2026, 11, 9)
    assert len(item.sessions) == 2
    # Half in 28 days, so the other half takes 28 more.
    assert item.forecast.on == TODAY + timedelta(days=28)
    assert item.forecast.days_late == (item.forecast.on - date(2027, 1, 31)).days
    assert [row.title for row in view(session).ambitions] == ["Engineer"]


def test_an_untouched_goal_has_no_forecast(session):
    target = goal(session, "Someday")
    task(session, target, "First")
    [item] = view(session).pinned
    assert item.forecast is None
    assert item.gained == 0
    assert item.activity.last_worked_on is None
