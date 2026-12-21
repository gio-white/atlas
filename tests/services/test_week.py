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
from atlas.domain.quests import QuestKind
from atlas.services import (
    RuleInput,
    archive_habit,
    create_habit,
    create_library_title,
    create_screen_app,
    create_screen_category,
    log_screen_session,
    log_sleep_session,
    set_habit_day,
    this_week,
    week_so_far,
)
from atlas.services.quests import complete_container, create_container, create_task, update_task
from atlas.services.time_blocks import (
    cancel_time_block,
    complete_time_block,
    create_time_block,
    miss_time_block,
)

# Thursday 13 Aug 2026, 18:00 UTC; the week started on Monday 10 Aug.
NOW = datetime(2026, 8, 13, 18, 0, tzinfo=UTC)
TODAY = date(2026, 8, 13)


@pytest.fixture(autouse=True)
def utc_zone(monkeypatch):
    monkeypatch.setenv("ATLAS_TZ", "UTC")


def _session_at(session, task_id: int, start: datetime):
    return create_time_block(
        session, task_id=task_id, start_at=start, end_at=start + timedelta(hours=1), now=NOW
    )


def test_an_empty_database_has_nothing_to_report(session):
    week = week_so_far(session, as_of=TODAY, now=NOW)

    assert week.week_start == date(2026, 8, 10)
    assert (week.sessions_kept, week.sessions_total) == (0, 0)
    assert week.habits_kept_share is None
    assert week.sleep_average_minutes is None
    assert week.sleep_nights == 0
    assert week.screen_score is None


def test_sessions_kept_this_week(session):
    task = create_task(session, title="Study", standalone=True, now=NOW)
    done = _session_at(session, task.id, datetime(2026, 8, 10, 9, tzinfo=UTC))
    missed = _session_at(session, task.id, datetime(2026, 8, 11, 9, tzinfo=UTC))
    _session_at(session, task.id, datetime(2026, 8, 12, 9, tzinfo=UTC))  # unconfirmed
    cancelled = _session_at(session, task.id, datetime(2026, 8, 12, 14, tzinfo=UTC))
    _session_at(session, task.id, datetime(2026, 8, 13, 20, tzinfo=UTC))  # later today
    last_week = _session_at(session, task.id, datetime(2026, 8, 7, 9, tzinfo=UTC))
    complete_time_block(session, done.id, now=NOW)
    complete_time_block(session, last_week.id, now=NOW)
    miss_time_block(session, missed.id, now=NOW)
    cancel_time_block(session, cancelled.id, now=NOW)

    week = week_so_far(session, as_of=TODAY, now=NOW)

    assert (week.sessions_kept, week.sessions_total) == (1, 3)


def test_looking_back_at_a_past_day_only_counts_answers_due_by_then(session):
    task = create_task(session, title="Study", standalone=True, now=NOW)
    _session_at(session, task.id, datetime(2026, 8, 10, 9, tzinfo=UTC))
    _session_at(session, task.id, datetime(2026, 8, 12, 9, tzinfo=UTC))

    monday = week_so_far(session, as_of=date(2026, 8, 10), now=NOW)

    assert monday.week_start == date(2026, 8, 10)
    assert (monday.sessions_kept, monday.sessions_total) == (0, 1)


def test_sleep_and_screen_come_from_their_own_views(session):
    for day, hours in ((date(2026, 8, 11), 7), (date(2026, 8, 12), 6)):
        wake = datetime.combine(day, datetime.min.time(), tzinfo=UTC) + timedelta(hours=7)
        log_sleep_session(session, started_at=wake - timedelta(hours=hours), ended_at=wake)
    create_screen_category(session, "learning", judgment=ScreenJudgment.USEFUL)
    create_screen_category(session, "social", judgment=ScreenJudgment.WASTE)
    create_screen_app(session, "docs", category_slug="learning")
    create_screen_app(session, "feed", category_slug="social")
    log_screen_session(session, "docs", minutes=90, occurred_on=date(2026, 8, 11))
    log_screen_session(session, "feed", minutes=30, occurred_on=date(2026, 8, 12))

    week = week_so_far(session, as_of=TODAY, now=NOW)

    assert week.sleep_nights == 2
    assert week.sleep_average_minutes == pytest.approx(390)
    assert week.screen_score == 75


def test_this_week_compares_the_same_weekdays_of_the_week_before(session):
    week = this_week(session, as_of=TODAY, now=NOW)

    assert (week.week_start, week.week_end, week.complete) == (
        date(2026, 8, 10),
        date(2026, 8, 16),
        False,
    )
    assert (week.current.week_start, week.current.as_of) == (date(2026, 8, 10), TODAY)
    assert (week.previous.week_start, week.previous.as_of) == (date(2026, 8, 3), date(2026, 8, 6))
    assert week.current.sleep_missing_nights == 4
    assert week.habits == []


def test_a_past_sunday_is_a_complete_week(session):
    week = this_week(session, as_of=date(2026, 8, 9), now=NOW)

    assert (week.week_start, week.complete) == (date(2026, 8, 3), True)
    assert week.previous.as_of == date(2026, 8, 2)


def test_tasks_milestones_and_titles_finished_in_the_window(session):
    at = datetime(2026, 8, 11, 10, tzinfo=UTC)
    earlier = datetime(2026, 8, 4, 10, tzinfo=UTC)
    for title, when in (("This week", at), ("Last week", earlier), ("Reopened", at)):
        task = create_task(session, title=title, standalone=True, now=when)
        update_task(session, task.id, {"status": TaskStatus.COMPLETED}, now=when)
        if title == "Reopened":
            update_task(session, task.id, {"status": TaskStatus.TODO}, now=at)
    goal = create_container(session, QuestKind.GOAL, {"title": "Ship"}, now=earlier)
    milestone = create_container(
        session, QuestKind.MILESTONE, {"title": "Beta", "goal_id": goal.id}, now=earlier
    )
    complete_container(session, QuestKind.MILESTONE, milestone.id, override=True, now=at)
    create_library_title(
        session,
        "dune",
        kind=LibraryKind.BOOK,
        status=LibraryStatus.DONE,
        finished_on=date(2026, 8, 12),
    )
    create_library_title(
        session,
        "later",
        kind=LibraryKind.BOOK,
        status=LibraryStatus.DONE,
        finished_on=date(2026, 8, 15),
    )

    week = this_week(session, as_of=TODAY, now=NOW)

    assert week.current.tasks_completed == 1
    assert week.previous.tasks_completed == 1
    assert week.current.milestones_completed == 1
    assert week.previous.milestones_completed == 0
    assert week.current.titles_finished == 1


def test_this_week_lists_active_habits_with_their_part_of_habits_kept(session):
    """Finished days count, and today once it is Done (habits brief §6)."""
    every_day = RuleInput(frequency=HabitFrequency.EVERY_DAY)
    create_habit(session, "Run", every_day, first_day=date(2026, 8, 1))
    create_habit(session, "Read", every_day, first_day=date(2026, 8, 1))
    create_habit(session, "Old habit", every_day, first_day=date(2026, 8, 1))
    archive_habit(session, "old-habit")
    for day in (date(2026, 8, 11), TODAY):
        set_habit_day(session, "read", day, HabitMarkResult.DONE, today=TODAY)

    week = this_week(session, as_of=TODAY, now=NOW)

    assert [(row.slug, row.done, row.target) for row in week.habits] == [
        ("read", 2, 4),
        ("run", 0, 3),
    ]
    assert (week.current.habits_kept, week.current.habits_judged) == (2, 7)
    assert week.current.habits_kept_share == 2 / 7


def test_screen_split_and_sleep_times(session):
    wake = datetime(2026, 8, 12, 7, tzinfo=UTC)
    log_sleep_session(session, started_at=wake - timedelta(hours=8), ended_at=wake)
    create_screen_category(session, "learning", judgment=ScreenJudgment.USEFUL)
    create_screen_category(session, "social", judgment=ScreenJudgment.WASTE)
    create_screen_app(session, "docs", category_slug="learning")
    create_screen_app(session, "feed", category_slug="social")
    log_screen_session(session, "docs", minutes=90, occurred_on=date(2026, 8, 11))
    log_screen_session(session, "feed", minutes=30, occurred_on=date(2026, 8, 12))
    log_screen_session(session, "feed", minutes=60, occurred_on=date(2026, 8, 5))

    week = this_week(session, as_of=TODAY, now=NOW)

    assert week.current.sleep_average_bedtime == pytest.approx(-60)
    assert week.current.sleep_average_wake == pytest.approx(420)
    assert (week.current.screen_good, week.current.screen_bad) == (90, 30)
    assert week.current.screen_total == 120
    assert week.current.screen_daily_average == pytest.approx(30)
    assert week.previous.screen_total == 60


def test_each_day_of_the_week_adds_up_to_its_numbers(session):
    task = create_task(session, title="Study", standalone=True, now=NOW)
    done = _session_at(session, task.id, datetime(2026, 8, 10, 9, tzinfo=UTC))
    complete_time_block(session, done.id, now=NOW)
    _session_at(session, task.id, datetime(2026, 8, 12, 9, tzinfo=UTC))  # unconfirmed
    log_sleep_session(
        session,
        started_at=datetime(2026, 8, 10, 23, tzinfo=UTC),
        ended_at=datetime(2026, 8, 11, 6, tzinfo=UTC),
    )
    create_library_title(
        session,
        slug="dune",
        name="Dune",
        kind=LibraryKind.BOOK,
        status=LibraryStatus.DONE,
        finished_on=date(2026, 8, 12),
    )

    week = this_week(session, as_of=TODAY, now=NOW)

    assert [day.day.day for day in week.days] == [10, 11, 12, 13]
    assert [(day.sessions_kept, day.sessions_total) for day in week.days] == [
        (1, 1),
        (0, 0),
        (0, 1),
        (0, 0),
    ]
    assert [day.sleep_minutes for day in week.days] == [None, 420, None, None]
    assert [day.titles_finished for day in week.days] == [0, 0, 1, 0]
    assert sum(day.sessions_kept for day in week.days) == week.current.sessions_kept
    assert sum(day.titles_finished for day in week.days) == week.current.titles_finished
