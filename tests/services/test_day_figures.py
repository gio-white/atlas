from datetime import UTC, date, datetime, timedelta

import pytest

from atlas.domain import (
    HabitFrequency,
    HabitMarkResult,
    LibraryKind,
    LibraryStatus,
    ScreenJudgment,
    TaskStatus,
)
from atlas.domain.habits import DayStatus
from atlas.services import (
    RuleInput,
    ValidationError,
    create_habit,
    create_library_title,
    create_screen_app,
    create_screen_category,
    day_detail,
    day_figures,
    log_screen_session,
    log_sleep_session,
    set_habit_day,
)
from atlas.services.quests import create_task, update_task
from atlas.services.time_blocks import cancel_time_block, complete_time_block, create_time_block

# Thursday 13 Aug 2026, 18:00 UTC.
NOW = datetime(2026, 8, 13, 18, 0, tzinfo=UTC)
TODAY = date(2026, 8, 13)


@pytest.fixture(autouse=True)
def utc_zone(monkeypatch):
    monkeypatch.setenv("ATLAS_TZ", "UTC")


def _session_at(session, task_id: int, start: datetime, minutes: int = 60):
    return create_time_block(
        session,
        task_id=task_id,
        start_at=start,
        end_at=start + timedelta(minutes=minutes),
        now=NOW,
    )


def _figures(session, start: date, end: date):
    return {row.day: row for row in day_figures(session, start=start, end=end, now=NOW)}


def test_every_day_of_the_span_is_listed_even_when_empty(session):
    days = day_figures(session, start=date(2026, 8, 1), end=date(2026, 8, 31), now=NOW)

    assert [row.day.day for row in days] == list(range(1, 32))
    assert all(row.sleep_minutes is None and row.sessions_total == 0 for row in days)


def test_sessions_count_their_minutes_when_done_and_are_planned_when_ahead(session):
    task = create_task(session, title="Study", standalone=True, now=NOW)
    done = _session_at(session, task.id, datetime(2026, 8, 10, 9, tzinfo=UTC), minutes=90)
    _session_at(session, task.id, datetime(2026, 8, 10, 14, tzinfo=UTC))  # unconfirmed
    _session_at(session, task.id, datetime(2026, 8, 20, 9, tzinfo=UTC))
    cancelled = _session_at(session, task.id, datetime(2026, 8, 20, 14, tzinfo=UTC))
    complete_time_block(session, done.id, now=NOW)
    cancel_time_block(session, cancelled.id, now=NOW)

    days = _figures(session, date(2026, 8, 10), date(2026, 8, 20))

    past, ahead = days[date(2026, 8, 10)], days[date(2026, 8, 20)]
    assert (past.sessions_kept, past.sessions_total, past.session_minutes) == (1, 2, 90)
    assert (past.sessions_planned, ahead.sessions_planned) == (0, 1)
    assert ahead.sessions_total == 0


def test_a_day_is_the_local_day(session, monkeypatch):
    monkeypatch.setenv("ATLAS_TZ", "Europe/Rome")
    task = create_task(session, title="Late", standalone=True, now=NOW)
    # 23:30 UTC on the 10th is 01:30 on the 11th in Rome.
    late = _session_at(session, task.id, datetime(2026, 8, 10, 23, 30, tzinfo=UTC), minutes=30)
    complete_time_block(session, late.id, now=NOW)
    update_task(
        session,
        task.id,
        {"status": TaskStatus.COMPLETED},
        now=datetime(2026, 8, 11, 22, 30, tzinfo=UTC),
    )

    days = _figures(session, date(2026, 8, 10), date(2026, 8, 12))

    assert [row.sessions_kept for row in days.values()] == [0, 1, 0]
    assert [row.tasks_completed for row in days.values()] == [0, 0, 1]


def test_habits_are_counted_up_to_today_and_never_after(session):
    create_habit(
        session, name="Read", rule=RuleInput(HabitFrequency.EVERY_DAY), first_day=date(2026, 8, 11)
    )
    set_habit_day(session, "read", date(2026, 8, 12), HabitMarkResult.DONE, today=TODAY)

    days = _figures(session, date(2026, 8, 10), date(2026, 8, 14))

    assert [(row.habits_done, row.habits_total) for row in days.values()] == [
        (0, 0),  # before its first day
        (0, 1),
        (1, 1),
        (0, 1),
        (0, 0),  # tomorrow
    ]


def test_a_span_is_at_most_a_leap_year(session):
    with pytest.raises(ValidationError):
        day_figures(session, start=date(2026, 1, 1), end=date(2027, 1, 2), now=NOW)
    with pytest.raises(ValidationError):
        day_figures(session, start=date(2026, 1, 2), end=date(2026, 1, 1), now=NOW)


def test_a_day_in_full_names_what_is_behind_its_figures(session):
    day = date(2026, 8, 12)
    create_habit(session, name="Read", rule=RuleInput(HabitFrequency.EVERY_DAY), first_day=day)
    set_habit_day(session, "read", day, HabitMarkResult.DONE, today=TODAY)
    wake = datetime(2026, 8, 12, 7, tzinfo=UTC)
    log_sleep_session(session, started_at=wake - timedelta(hours=8), ended_at=wake)
    create_screen_category(session, "learning", judgment=ScreenJudgment.USEFUL)
    create_screen_app(session, "docs", category_slug="learning")
    log_screen_session(session, "docs", minutes=45, occurred_on=day)
    task = create_task(session, title="Study", standalone=True, now=NOW)
    block = _session_at(session, task.id, datetime(2026, 8, 12, 9, tzinfo=UTC))
    complete_time_block(session, block.id, now=NOW)
    update_task(session, task.id, {"status": TaskStatus.COMPLETED}, now=wake)
    create_task(session, title="Pay rent", standalone=True, due_on=day, now=NOW)
    create_library_title(
        session, "dune", kind=LibraryKind.BOOK, status=LibraryStatus.DONE, finished_on=day
    )

    detail = day_detail(session, day=day, now=NOW)

    assert detail.figures == _figures(session, day, day)[day]
    assert [(row.name, row.status) for row in detail.habits] == [("Read", DayStatus.DONE)]
    assert (detail.bed_offset, detail.wake_offset) == (-60, 420)
    assert detail.figures.screen_good == 45
    assert [(row.title, row.block.minutes) for row in detail.sessions] == [("Study", 60)]
    assert detail.tasks_completed == ["Study"]
    assert detail.tasks_due == ["Pay rent"]
    assert [row.slug for row in detail.titles_finished] == ["dune"]


def test_a_day_ahead_holds_its_plan_only(session):
    create_habit(session, name="Read", rule=RuleInput(HabitFrequency.EVERY_DAY), first_day=TODAY)
    task = create_task(session, title="Study", standalone=True, now=NOW)
    _session_at(session, task.id, datetime(2026, 8, 20, 9, tzinfo=UTC))

    detail = day_detail(session, day=date(2026, 8, 20), now=NOW)

    assert detail.habits == []
    assert [row.title for row in detail.sessions] == ["Study"]
    assert detail.figures.sleep_minutes is None
