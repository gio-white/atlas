"""This week: the numbers of one Monday-to-`as_of` window, each from its section's own rule.

`week_numbers` computes one window; `this_week` adds the same window one week earlier for the
comparison, each habit's part of Habits kept, and each day (`week_days`); `week_so_far` is
Home's four of them. Nothing here is stored.
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from sqlmodel import Session, col, func, select

from atlas.db.models import Milestone, Task, TimeBlock
from atlas.domain import Period, QuestStatus, TaskStatus
from atlas.domain.quests import as_utc, sessions_kept
from atlas.services.clock import resolve_today
from atlas.services.habit_data import HabitData
from atlas.services.habit_views import (
    habits_by_day,
    habits_kept,
    habits_kept_by_habit,
    load_habit_data,
)
from atlas.services.library import library_dashboard, titles_finished_by_day
from atlas.services.quest_views import local_day_bounds
from atlas.services.quests import block_view
from atlas.services.screen import screen_daily, screen_period_math
from atlas.services.sleep import sleep_night_readings, sleep_view


@dataclass(frozen=True, slots=True)
class WeekNumbers:
    """One window, from `week_start` (a Monday) to `as_of`, both local dates, inclusive."""

    as_of: date
    week_start: date
    sessions_kept: int
    sessions_total: int
    tasks_completed: int
    milestones_completed: int
    habits_kept: int
    habits_judged: int
    habits_kept_share: float | None
    sleep_average_minutes: float | None
    sleep_average_bedtime: float | None
    sleep_average_wake: float | None
    sleep_nights: int
    sleep_missing_nights: int
    screen_total: float | None
    screen_daily_average: float | None
    screen_score: int | None
    screen_good: float | None
    screen_neutral: float | None
    screen_bad: float | None
    titles_finished: int


@dataclass(frozen=True, slots=True)
class WeekHabit:
    """An active habit on This week with its part of Habits kept: Done (capped at the target)
    over the target for Monday to `as_of`. The rows add up to Habits kept."""

    slug: str
    name: str
    done: int
    target: int


@dataclass(frozen=True, slots=True)
class WeekDay:
    """One day of the week for the cards' seven bars, by the same rules as `WeekNumbers`."""

    day: date
    sessions_kept: int
    sessions_total: int
    habits_done: int
    habits_total: int
    """The day's scheduled habits, as in the Day view's strip."""
    sleep_minutes: float | None
    """The night you woke up from that day; None when it has no data."""
    screen_good: float
    screen_neutral: float
    screen_bad: float
    titles_finished: int


@dataclass(frozen=True, slots=True)
class ThisWeek:
    """The week holding `as_of`, counted up to `as_of`, against the same days a week earlier.

    `complete` is true once `as_of` is the Sunday, so the whole week is counted. `previous`
    covers the same weekdays of the week before, so a week in progress is compared like for like.
    """

    as_of: date
    week_start: date
    week_end: date
    complete: bool
    current: WeekNumbers
    previous: WeekNumbers
    habits: list[WeekHabit]
    days: list[WeekDay]
    """Monday to `as_of`, in order."""


@dataclass(frozen=True, slots=True)
class WeekSoFar:
    as_of: date
    week_start: date
    sessions_kept: int
    sessions_total: int
    habits_kept: int
    habits_judged: int
    habits_kept_share: float | None
    sleep_average_minutes: float | None
    sleep_nights: int
    screen_score: int | None


def week_numbers(
    session: Session,
    *,
    as_of: date,
    now: datetime | None = None,
    habit_data: HabitData | None = None,
) -> WeekNumbers:
    monday = as_of - timedelta(days=as_of.weekday())
    week_start, _ = local_day_bounds(monday)
    _, day_end = local_day_bounds(as_of)
    # Looking back at a past day, "now" is the end of that day: later answers do not exist yet.
    now = min(as_utc(now) if now is not None else datetime.now(UTC), day_end)
    start_naive, end_naive = week_start.replace(tzinfo=None), day_end.replace(tzinfo=None)

    blocks = session.exec(
        select(TimeBlock).where(
            col(TimeBlock.start_at) >= start_naive, col(TimeBlock.start_at) < end_naive
        )
    ).all()
    kept = sessions_kept([block_view(row) for row in blocks], week_start, day_end, now)
    tasks = session.exec(
        select(func.count())
        .select_from(Task)
        .where(
            Task.status == TaskStatus.COMPLETED,
            col(Task.completed_at) >= start_naive,
            col(Task.completed_at) < end_naive,
        )
    ).one()
    milestones = session.exec(
        select(func.count())
        .select_from(Milestone)
        .where(
            Milestone.status == QuestStatus.COMPLETED,
            col(Milestone.completed_at) >= start_naive,
            col(Milestone.completed_at) < end_naive,
        )
    ).one()

    habits = habits_kept(session, monday, as_of, now=now, data=habit_data)
    days = (as_of - monday).days + 1
    sleep = sleep_view(session, as_of=as_of, days=days)
    screen = screen_period_math(session, as_of=as_of, period=Period.WEEK)
    library = library_dashboard(session, as_of=as_of, period=Period.WEEK)
    return WeekNumbers(
        as_of=as_of,
        week_start=monday,
        sessions_kept=kept.kept,
        sessions_total=kept.total,
        tasks_completed=tasks,
        milestones_completed=milestones,
        habits_kept=habits.done,
        habits_judged=habits.target,
        habits_kept_share=habits.share,
        sleep_average_minutes=sleep.average_asleep,
        sleep_average_bedtime=sleep.average_bed_offset,
        sleep_average_wake=sleep.average_wake_offset,
        sleep_nights=sleep.nights_logged,
        sleep_missing_nights=days - sleep.nights_logged,
        screen_total=screen.total,
        screen_daily_average=screen.daily_average,
        screen_score=screen.score,
        screen_good=screen.useful,
        screen_neutral=screen.neutral,
        screen_bad=screen.waste,
        titles_finished=library.finished_in_range,
    )


def week_days(
    session: Session, *, as_of: date, now: datetime | None = None, habit_data: HabitData | None
) -> list[WeekDay]:
    """Each day from the Monday of `as_of`'s week to `as_of`, one read per section."""
    monday = as_of - timedelta(days=as_of.weekday())
    dates = [monday + timedelta(days=offset) for offset in range((as_of - monday).days + 1)]
    bounds = [local_day_bounds(day) for day in dates]
    now = min(as_utc(now) if now is not None else datetime.now(UTC), bounds[-1][1])
    rows = session.exec(
        select(TimeBlock).where(
            col(TimeBlock.start_at) >= bounds[0][0].replace(tzinfo=None),
            col(TimeBlock.start_at) < bounds[-1][1].replace(tzinfo=None),
        )
    ).all()
    blocks = [block_view(row) for row in rows]
    habits = habits_by_day(session, monday, as_of, now=now, data=habit_data)
    nights = sleep_night_readings(session, monday, as_of)
    screen = {bar.date: bar for bar in screen_daily(session, start=monday, end=as_of)}
    finished = titles_finished_by_day(session, monday, as_of)
    out = []
    for day, (start, end), habit in zip(dates, bounds, habits, strict=True):
        kept = sessions_kept(blocks, start, end, now)
        night, bar = nights.get(day), screen.get(day)
        out.append(
            WeekDay(
                day=day,
                sessions_kept=kept.kept,
                sessions_total=kept.total,
                habits_done=habit.done,
                habits_total=habit.total,
                sleep_minutes=night.asleep_minutes if night is not None else None,
                screen_good=bar.useful if bar is not None else 0,
                screen_neutral=bar.neutral if bar is not None else 0,
                screen_bad=bar.waste if bar is not None else 0,
                titles_finished=finished.get(day, 0),
            )
        )
    return out


def this_week(
    session: Session, *, as_of: date | None = None, now: datetime | None = None
) -> ThisWeek:
    as_of = resolve_today(as_of)
    # Both weeks' Habits kept read only from the Monday a week before.
    previous_monday = as_of - timedelta(days=as_of.weekday() + 7)
    habit_data = load_habit_data(session, as_of, since=previous_monday)
    current = week_numbers(session, as_of=as_of, now=now, habit_data=habit_data)
    previous = week_numbers(
        session, as_of=as_of - timedelta(days=7), now=now, habit_data=habit_data
    )
    week_end = current.week_start + timedelta(days=6)
    return ThisWeek(
        as_of=as_of,
        week_start=current.week_start,
        week_end=week_end,
        complete=as_of >= week_end,
        current=current,
        previous=previous,
        habits=[
            WeekHabit(slug=habit.slug, name=habit.name, done=figure.done, target=figure.target)
            for habit, figure in habits_kept_by_habit(
                session, current.week_start, as_of, now=now, data=habit_data
            )
        ],
        days=week_days(session, as_of=as_of, now=now, habit_data=habit_data),
    )


def week_so_far(
    session: Session, *, as_of: date | None = None, now: datetime | None = None
) -> WeekSoFar:
    numbers = week_numbers(session, as_of=resolve_today(as_of), now=now)
    return WeekSoFar(
        as_of=numbers.as_of,
        week_start=numbers.week_start,
        sessions_kept=numbers.sessions_kept,
        sessions_total=numbers.sessions_total,
        habits_kept=numbers.habits_kept,
        habits_judged=numbers.habits_judged,
        habits_kept_share=numbers.habits_kept_share,
        sleep_average_minutes=numbers.sleep_average_minutes,
        sleep_nights=numbers.sleep_nights,
        screen_score=numbers.screen_score,
    )
