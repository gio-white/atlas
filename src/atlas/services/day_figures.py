"""Days on the calendar: what each local day holds, for any span, and one day in full.

`day_figures` is one row of numbers per day (the calendar's heat map, and This week's bars);
`day_detail` names what is behind one day's numbers. Every number follows its own section's
rule, and nothing here is stored.
"""

from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from sqlmodel import Session, col, select

from atlas.db.models import LibraryTitle, Milestone, Task, TimeBlock
from atlas.domain import LibraryStatus, QuestStatus, TaskStatus, TimeBlockStatus
from atlas.domain.habit_sources import SourceFeed
from atlas.domain.habits import DayStatus
from atlas.domain.instants import as_utc, local_date, naive_day_range
from atlas.domain.quests import sessions_kept
from atlas.native import engine
from atlas.services.errors import ValidationError
from atlas.services.habit_data import AnyData, load_feeds
from atlas.services.habit_views import habits_by_day, habits_on
from atlas.services.library import titles_finished_by_day
from atlas.services.quest_views import local_day_bounds
from atlas.services.quests import BlockItem, block_item, block_view
from atlas.services.screen import screen_daily
from atlas.services.sleep import sleep_night_readings
from atlas.settings import load_settings

DAYS_MAX = 366
"""The longest span one request may ask for: a leap year, for the calendar's Year view."""


@dataclass(frozen=True, slots=True)
class DayFigures:
    """One local day in numbers. Days after today hold only their planned sessions."""

    day: date
    sessions_kept: int
    sessions_total: int
    sessions_planned: int
    """Sessions still to come that day: planned and not ended yet."""
    session_minutes: float
    """The length of the day's sessions marked done."""
    tasks_completed: int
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
class DayHabit:
    slug: str
    name: str
    status: DayStatus


@dataclass(frozen=True, slots=True)
class DaySession:
    block: BlockItem
    title: str
    """The task it is for."""


@dataclass(frozen=True, slots=True)
class DayTitle:
    slug: str
    name: str


@dataclass(frozen=True, slots=True)
class DayDetail:
    """One local day in full: its figures and the names behind them."""

    figures: DayFigures
    bed_offset: float | None
    """Bedtime and wake time in minutes from local midnight, bedtime negative before it."""
    wake_offset: float | None
    habits: list[DayHabit]
    """The day's scheduled habits, Morning first; none after today."""
    sessions: list[DaySession]
    """Its sessions in time order, cancelled ones left out."""
    tasks_completed: list[str]
    tasks_due: list[str]
    """Open tasks due that day."""
    milestones_completed: list[str]
    titles_finished: list[DayTitle]


def day_figures(
    session: Session,
    *,
    start: date,
    end: date,
    today: date | None = None,
    now: datetime | None = None,
    habit_data: AnyData | None = None,
) -> list[DayFigures]:
    """Each day from `start` to `end`, one read per section. `today` is the last day judged
    (the real one by default): This week passes its *As of* day."""
    if end < start:
        raise ValidationError("end must be on or after start")
    if (end - start).days + 1 > DAYS_MAX:
        raise ValidationError(f"a span is at most {DAYS_MAX} days")
    now, today = _clock(now, today)
    dates = [start + timedelta(days=offset) for offset in range((end - start).days + 1)]
    blocks: dict[date, list[TimeBlock]] = defaultdict(list)
    for row in _blocks(session, start, end):
        blocks[_local_date(row.start_at)].append(row)
    tasks = Counter(_local_date(at) for at in _tasks_completed_at(session, start, end))
    judged = min(end, today)
    seen = judged >= start
    habits = (
        {
            count.day: count
            for count in habits_by_day(session, start, judged, now=now, data=habit_data)
        }
        if seen
        else {}
    )
    asleep, screen = _sleep_and_screen(session, start, judged) if seen else ({}, {})
    finished = titles_finished_by_day(session, start, end)
    out = []
    for day in dates:
        views = [block_view(row) for row in blocks[day]]
        kept = sessions_kept(views, *local_day_bounds(day), now) if views else None
        habit = habits.get(day)
        good, bad, neutral = screen.get(day, (0, 0, 0))
        out.append(
            DayFigures(
                day=day,
                sessions_kept=kept.kept if kept is not None else 0,
                sessions_total=kept.total if kept is not None else 0,
                sessions_planned=sum(
                    view.status is TimeBlockStatus.SCHEDULED and as_utc(view.end_at) > now
                    for view in views
                ),
                session_minutes=sum(
                    (as_utc(view.end_at) - as_utc(view.start_at)).total_seconds() / 60
                    for view in views
                    if view.status is TimeBlockStatus.COMPLETED
                ),
                tasks_completed=tasks[day],
                habits_done=habit.done if habit is not None else 0,
                habits_total=habit.total if habit is not None else 0,
                sleep_minutes=asleep.get(day),
                screen_good=good,
                screen_neutral=neutral,
                screen_bad=bad,
                titles_finished=finished.get(day, 0),
            )
        )
    return out


def _sleep_and_screen(
    session: Session, start: date, end: date
) -> tuple[dict[date, float | None], dict[date, tuple[float, float, float]]]:
    """Each day's minutes asleep, and its screen minutes as (good, bad, neutral). A year of them
    is read by the Rust engine when it is there."""
    if engine() is None:
        nights = sleep_night_readings(session, start, end)
        bars = screen_daily(session, start=start, end=end)
        return (
            {day: night.asleep_minutes for day, night in nights.items()},
            {bar.date: (bar.useful, bar.waste, bar.neutral) for bar in bars},
        )
    feeds = load_feeds(session, start, end, frozenset({SourceFeed.SLEEP_STAGES, SourceFeed.SCREEN}))
    return (
        {date.fromordinal(day): asleep for day, _bed, _wake, asleep in feeds.night_rows()},
        {
            start + timedelta(days=offset): minutes
            for offset, minutes in enumerate(feeds.screen_rows())
        },
    )


def day_detail(session: Session, *, day: date, now: datetime | None = None) -> DayDetail:
    """One day in full. Its figures are the ones `day_figures` gives for it."""
    now, today = _clock(now, None)
    (figures,) = day_figures(session, start=day, end=day, now=now)
    night = sleep_night_readings(session, day, day).get(day) if day <= today else None
    rows = [
        row
        for row in _blocks(session, day, day)
        if TimeBlockStatus(row.status) is not TimeBlockStatus.CANCELLED
    ]
    titles = _task_titles(session, {row.task_id for row in rows})
    due = session.exec(
        select(Task.title)
        .where(
            Task.due_on == day,
            Task.status != TaskStatus.COMPLETED,
            col(Task.archived_at).is_(None),
        )
        .order_by(col(Task.position), col(Task.id))
    ).all()
    finished = session.exec(
        select(LibraryTitle.slug, LibraryTitle.name)
        .where(LibraryTitle.status == LibraryStatus.DONE, LibraryTitle.finished_on == day)
        .order_by(LibraryTitle.name)
    ).all()
    habits = habits_on(session, day, today=today, now=now) if day <= today else []
    return DayDetail(
        figures=figures,
        bed_offset=night.bed_offset if night is not None else None,
        wake_offset=night.wake_offset if night is not None else None,
        habits=[DayHabit(habit.slug, habit.name, result.status) for habit, result in habits],
        sessions=[DaySession(block_item(row, now), titles[row.task_id]) for row in rows],
        tasks_completed=_completed_titles(session, Task, TaskStatus.COMPLETED, day),
        tasks_due=list(due),
        milestones_completed=_completed_titles(session, Milestone, QuestStatus.COMPLETED, day),
        titles_finished=[DayTitle(slug, name) for slug, name in finished],
    )


def _clock(now: datetime | None, today: date | None) -> tuple[datetime, date]:
    """The instant and the local day to judge by. Looking back at a past day, "now" is the end
    of that day: later answers do not exist yet."""
    now = as_utc(now) if now is not None else datetime.now(UTC)
    if today is None:
        return now, _local_date(now)
    return min(now, local_day_bounds(today)[1]), today


def _local_date(at: datetime) -> date:
    return local_date(at, load_settings().timezone)


def _naive_bounds(start: date, end: date) -> tuple[datetime, datetime]:
    """The span's UTC bounds as the database stores them, without a zone."""
    return naive_day_range(start, end, load_settings().timezone)


def _blocks(session: Session, start: date, end: date) -> list[TimeBlock]:
    first, last = _naive_bounds(start, end)
    return list(
        session.exec(
            select(TimeBlock)
            .where(col(TimeBlock.start_at) >= first, col(TimeBlock.start_at) < last)
            .order_by(col(TimeBlock.start_at), col(TimeBlock.id))
        ).all()
    )


def _tasks_completed_at(session: Session, start: date, end: date) -> list[datetime]:
    first, last = _naive_bounds(start, end)
    rows = session.exec(
        select(Task.completed_at).where(
            Task.status == TaskStatus.COMPLETED,
            col(Task.completed_at) >= first,
            col(Task.completed_at) < last,
        )
    ).all()
    return [at for at in rows if at is not None]


def _completed_titles(
    session: Session,
    model: type[Task] | type[Milestone],
    status: TaskStatus | QuestStatus,
    day: date,
) -> list[str]:
    first, last = _naive_bounds(day, day)
    return list(
        session.exec(
            select(model.title)
            .where(
                model.status == status,
                col(model.completed_at) >= first,
                col(model.completed_at) < last,
            )
            .order_by(col(model.completed_at), col(model.id))
        ).all()
    )


def _task_titles(session: Session, ids: set[int]) -> dict[int, str]:
    if not ids:
        return {}
    rows = session.exec(select(Task.id, Task.title).where(col(Task.id).in_(ids))).all()
    return {task_id: title for task_id, title in rows if task_id is not None}
