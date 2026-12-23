"""Habit results for the screens: one day, one week, one habit, and Habits kept (habits brief
§6–§8). Everything is computed on read from rules, marks, freezes, and the data feeds.

The *As of* date is "today": a past date is judged as if that day had just ended, with the data
stored now (habits plan, assumptions).
"""

from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlmodel import Session, col, select

from atlas.db.models import Habit, HabitFreeze, HabitMark, HabitNote, HabitRule
from atlas.domain import HabitMarkResult, Period, TimeOfDay
from atlas.domain.buckets import bucket_for, previous_bucket
from atlas.domain.enums import HabitCheck
from atlas.domain.habit_sources import SourceFeed, source_spec
from atlas.domain.habits import (
    Clock,
    DayResult,
    DayStatus,
    HabitFacts,
    PeriodResult,
    PeriodState,
    PeriodTarget,
    RuleSpec,
    best_streak,
    current_streak,
    day_result,
    kept_counts,
    kept_last_4_weeks,
    period_target,
    periods,
    share,
)
from atlas.domain.instants import as_utc
from atlas.services.clock import resolve_today
from atlas.services.errors import ValidationError
from atlas.services.habit_data import HabitData
from atlas.services.habits import (
    HabitView,
    get_habit,
    habit_notes,
    habit_view,
    habit_views_on,
    list_freezes,
    list_habits,
)
from atlas.settings import load_settings

TIME_OF_DAY_ORDER = (TimeOfDay.MORNING, TimeOfDay.AFTERNOON, TimeOfDay.EVENING, TimeOfDay.ANYTIME)
HISTORY_WEEKS = 12
RECENT_DAYS = 14
RECENT_DAYS_MAX = 91
"""The longest `recent` a habit's page can ask for: 13 weeks, for the detail heatmap."""
TREND_WEEKS = 8
TREND_MONTHS = 6
STREAK_WEEKS = 8
"""How far back the Day tab first looks for a streak's break; a longer streak reads it all."""


@dataclass(frozen=True, slots=True)
class Streak:
    count: int
    period: Period
    """The unit: days, weeks, or months, from the rule in force today."""


@dataclass(frozen=True, slots=True)
class PeriodProgress:
    """A weekly or monthly habit's figure: "2 of 4 this week", "1 of 2 this month"."""

    period: Period
    done: int
    target: int


@dataclass(frozen=True, slots=True)
class HabitResults:
    """One habit's facts and every period through the last day asked for."""

    habit: Habit
    facts: HabitFacts
    clock: Clock
    periods: list[PeriodResult]
    """Every period through the last day asked for: from the first day, or from the period
    holding `since` when the caller asked for recent ones only."""
    since: date | None = None

    def day(self, day: date) -> DayResult:
        return day_result(self.facts, day, self.clock)

    def streak(self) -> Streak:
        finished = [result for result in self.periods if result.start <= self.clock.today]
        return Streak(current_streak(finished), self.facts.rule_on(self.clock.today).period)

    def streak_settled(self) -> bool:
        """Whether `streak` is exact: the periods go back to the first day, or to a missed one,
        where the streak stops counting."""
        if self.since is None or self.since <= self.facts.first_day:
            return True
        return any(result.state is PeriodState.MISSED for result in self.periods)

    def progress(self, day: date) -> PeriodProgress | None:
        for result in self.periods:
            if result.period is not Period.DAY and result.start <= day <= result.end:
                return PeriodProgress(result.period, result.done, result.target)
        return None


@dataclass(frozen=True, slots=True)
class HabitDayRow:
    view: HabitView
    result: DayResult
    streak: Streak
    progress: PeriodProgress | None


@dataclass(frozen=True, slots=True)
class DayCount:
    """One day of the week strip: how many of its scheduled, unfrozen habits are done."""

    day: date
    done: int
    total: int


@dataclass(frozen=True, slots=True)
class HabitsDay:
    day: date
    as_of: date
    done: int
    total: int
    week: list[DayCount]
    rows: list[HabitDayRow]


@dataclass(frozen=True, slots=True)
class KeptFigure:
    done: int
    target: int
    share: float | None


@dataclass(frozen=True, slots=True)
class SpanKept:
    """Habits kept in one week or month (to the As of day for the current one)."""

    start: date
    end: date
    done: int
    target: int
    share: float | None


@dataclass(frozen=True, slots=True)
class HabitSpanRow:
    view: HabitView
    days: list[DayResult]
    """Every day of the week or month."""
    streak: Streak
    progress: PeriodProgress | None
    target: PeriodTarget | None
    """The whole week's or month's target and pace; None when it asks nothing of the habit."""
    best_streak: int
    kept: KeptFigure
    """This habit's part of Habits kept, from the first day to the As of day."""
    kept_previous: KeptFigure
    """The same days of the week or month before."""
    kept_last_4_weeks: KeptFigure
    trend: list[SpanKept]
    """This habit's part of Habits kept for each of the last weeks or months, oldest first."""


@dataclass(frozen=True, slots=True)
class HabitsSpan:
    """The Habits page for one Monday–Sunday week or one calendar month."""

    span: Period
    """`week` or `month`."""
    as_of: date
    start: date
    end: date
    rows: list[HabitSpanRow]
    kept: KeptFigure
    """Habits kept from the first day to `as_of` (the whole span once it is over)."""
    kept_previous: KeptFigure
    """The same days of the week or month before."""
    kept_last_4_weeks: KeptFigure
    """Kept ÷ judged periods across active habits, as each habit page's figure."""
    days: list[DayCount]
    """Each day: how many scheduled, unfrozen habits were done."""
    trend: list[SpanKept]
    """Habits kept for each of the last 8 weeks or 6 months, oldest first; the last is this one."""


@dataclass(frozen=True, slots=True)
class HabitDetail:
    view: HabitView
    as_of: date
    current_streak: Streak
    best_streak: int
    kept_last_4_weeks: KeptFigure
    history: list[PeriodResult]
    """The last 12 weeks: one period per day for a daily habit, per week or month otherwise."""
    recent: list[DayResult]
    """The last 14 days (or the `days` asked for), newest first."""
    freezes: list[HabitFreeze]
    notes: list[HabitNote]
    """Your day notes within `recent`, oldest first."""


def habit_clock(as_of: date | None = None, now: datetime | None = None) -> Clock:
    """Today is the As of date. On the real today the clock is the current minute; a past date
    is the whole day, as if it had just ended."""
    settings = load_settings()
    instant = as_utc(now) if now is not None else datetime.now(UTC)
    real_today = instant.astimezone(settings.timezone).date()
    today = resolve_today(as_of) if as_of is not None else real_today
    if today < real_today:
        return Clock(today)
    if today > real_today:
        return Clock(today, 0)
    local = instant.astimezone(settings.timezone)
    return Clock(today, local.hour * 60 + local.minute + local.second / 60)


def habit_results(
    session: Session,
    habits: Sequence[Habit],
    last: date,
    clock: Clock,
    data: HabitData | None = None,
    since: date | None = None,
) -> list[HabitResults]:
    """Each habit's periods through `last`, reading each feed once. `data`, when it covers
    those days, is used instead of reading the feeds again (several views in one answer share
    one read).

    By default the periods start on each habit's first day, which streaks and the best streak
    need. With `since`, only the periods that end on or after it are worked out, and only their
    marks and readings are read: a week's Habits kept then costs the same after years of data.
    """
    if not habits:
        return []
    ids = [habit.id for habit in habits]
    reach = _reach(since) if since is not None else None
    rules = _by_habit(session, HabitRule, ids, HabitRule.starts_on)
    marks = _marks(session, ids, reach)
    freezes = session.exec(select(HabitFreeze.habit_id, HabitFreeze.start_on, HabitFreeze.end_on))
    shared: list[tuple[date, date]] = []
    own: dict[int | None, list[tuple[date, date]]] = defaultdict(list)
    for habit_id, start_on, end_on in freezes:
        (shared if habit_id is None else own[habit_id]).append((start_on, end_on))
    specs = {habit.id: [_spec(rule) for rule in rules[habit.id]] for habit in habits}
    data_first = [
        _read_from(habit.first_day, reach)
        for habit in habits
        if any(spec.check is HabitCheck.DATA for spec in specs[habit.id])
    ]
    feeds = _feeds(spec for habit in habits for spec in specs[habit.id])
    if not data_first:
        data = None
    elif data is None or not data.covers(min(data_first), last, feeds):
        data = HabitData.load(session, min(data_first), last, feeds)
    out: list[HabitResults] = []
    for habit in habits:
        bare = HabitFacts(first_day=habit.first_day, rules=tuple(specs[habit.id]))
        readings = {}
        if data is not None:
            day = _read_from(habit.first_day, reach)
            while day <= last:
                rule = bare.rule_on(day)
                if rule.check is HabitCheck.DATA:
                    readings[day] = data.reading(rule, day)
                day += timedelta(days=1)
        facts = HabitFacts(
            first_day=habit.first_day,
            rules=bare.rules,
            marks=marks[habit.id],
            freezes=tuple(shared + own[habit.id]),
            readings=readings,
        )
        out.append(HabitResults(habit, facts, clock, periods(facts, last, clock, since), since))
    return out


def _feeds(specs: Iterable[RuleSpec]) -> frozenset[SourceFeed]:
    """The feeds data rules read, so a load skips the others."""
    return frozenset(
        source_spec(spec.source).feed
        for spec in specs
        if spec.check is HabitCheck.DATA and spec.source is not None
    )


def _reach(since: date) -> date:
    """The first day any period holding `since` can start on: its week's Monday or its month's
    first day, whichever is earlier."""
    return min(bucket_for(since, Period.WEEK).start, bucket_for(since, Period.MONTH).start)


def _read_from(first_day: date, reach: date | None) -> date:
    return first_day if reach is None else max(first_day, reach)


def _settle_streaks(
    session: Session, results: list[HabitResults], last: date, clock: Clock
) -> list[HabitResults]:
    """Recent periods answer most streaks; a habit whose streak runs past them is worked out
    again from its first day, so every streak stays exact."""
    long = [item.habit for item in results if not item.streak_settled()]
    if not long:
        return results
    full = {item.habit.id: item for item in habit_results(session, long, last, clock)}
    return [full.get(item.habit.id, item) for item in results]


def habits_day(
    session: Session, *, as_of: date | None = None, now: datetime | None = None
) -> HabitsDay:
    """The Day tab (brief §7): today's scheduled habits with their results, Morning first, and
    the Monday–Sunday strip of how many were done each day."""
    clock = habit_clock(as_of, now)
    day = clock.today
    monday = day - timedelta(days=day.weekday())
    sunday = monday + timedelta(days=6)
    last = max(sunday, day)
    recent = habit_results(
        session, _active(session), last, clock, since=monday - timedelta(weeks=STREAK_WEEKS)
    )
    results = _settle_streaks(session, recent, last, clock)
    week = [_count(results, monday + timedelta(days=offset)) for offset in range(7)]
    scheduled = [item for item in results if item.day(day).status is not DayStatus.NOT_SCHEDULED]
    views = habit_views_on(session, [item.habit for item in scheduled], day)
    rows = []
    for item, view in zip(scheduled, views, strict=True):
        rows.append(
            HabitDayRow(
                view=view,
                result=item.day(day),
                streak=item.streak(),
                progress=item.progress(day),
            )
        )
    count = _count(results, day)
    return HabitsDay(day, day, count.done, count.total, week, rows)


def habits_week(
    session: Session, *, as_of: date | None = None, now: datetime | None = None
) -> HabitsSpan:
    """The Habits page's Week view: every active habit's Monday–Sunday with its week target and
    pace, and the figures under the calendar, with the last 8 weeks."""
    clock = habit_clock(as_of, now)
    first = bucket_for(clock.today, Period.WEEK).start
    return _habits_span(session, Period.WEEK, first, clock, TREND_WEEKS, now)


def habits_month(
    session: Session, *, as_of: date | None = None, now: datetime | None = None
) -> HabitsSpan:
    """The Habits page's Month view: every active habit's calendar month with its month target
    and pace, and the figures under the calendar, with the last 6 months."""
    clock = habit_clock(as_of, now)
    first = bucket_for(clock.today, Period.MONTH).start
    return _habits_span(session, Period.MONTH, first, clock, TREND_MONTHS, now)


def _habits_span(
    session: Session,
    span: Period,
    first: date,
    clock: Clock,
    trend_count: int,
    now: datetime | None,
) -> HabitsSpan:
    """One week or month of the Habits page, starting on `first`. "Before" is the same days of
    the span before, judged like for like (its last day as "today")."""
    today = clock.today
    last = bucket_for(first, span).end
    days = [first + timedelta(days=offset) for offset in range((last - first).days + 1)]
    before_first = previous_bucket(bucket_for(first, span)).start
    before_last = _same_day(before_first, today, first, span)
    spans = [bucket_for(first, span)]
    while len(spans) < trend_count:
        spans.insert(0, previous_bucket(spans[0]))
    data = load_habit_data(session, last)
    results = habit_results(session, _active(session), last, clock, data)
    before = {
        habit.id: figure
        for habit, figure in habits_kept_by_habit(
            session, before_first, before_last, now=now, data=data
        )
    }
    views = habit_views_on(session, [item.habit for item in results], today)
    rows = []
    for item, view in zip(results, views, strict=True):
        kept, judged = kept_last_4_weeks(item.periods, today)
        rows.append(
            HabitSpanRow(
                view=view,
                days=[item.day(day) for day in days],
                streak=item.streak(),
                progress=item.progress(today),
                target=period_target(item.periods, first, last, today),
                best_streak=best_streak(item.periods),
                kept=_kept([item], first, today),
                kept_previous=before.get(item.habit.id, KeptFigure(0, 0, None)),
                kept_last_4_weeks=KeptFigure(kept, judged, share(kept, judged)),
                trend=[_span_kept([item], bucket.start, bucket.end, today) for bucket in spans],
            )
        )
    before_done = sum(figure.done for figure in before.values())
    before_target = sum(figure.target for figure in before.values())
    four_done = sum(row.kept_last_4_weeks.done for row in rows)
    four_judged = sum(row.kept_last_4_weeks.target for row in rows)
    return HabitsSpan(
        span=span,
        as_of=today,
        start=first,
        end=last,
        rows=rows,
        kept=_kept(results, first, today),
        kept_previous=KeptFigure(before_done, before_target, share(before_done, before_target)),
        kept_last_4_weeks=KeptFigure(four_done, four_judged, share(four_done, four_judged)),
        days=[_count(results, day) for day in days],
        trend=[_span_kept(results, bucket.start, bucket.end, today) for bucket in spans],
    )


def _same_day(before_first: date, today: date, first: date, span: Period) -> date:
    """The day of the span before that matches `today`: a week earlier, or the same day of the
    month before (its last day when that month is shorter)."""
    if span is Period.WEEK:
        return today - timedelta(days=7)
    before_last = bucket_for(before_first, Period.MONTH).end
    return min(before_first + (today - first), before_last)


def habit_detail(
    session: Session,
    slug: str,
    *,
    as_of: date | None = None,
    now: datetime | None = None,
    days: int = RECENT_DAYS,
) -> HabitDetail:
    """One habit's page (brief §8): streaks, Kept last 4 weeks, 12 weeks of history, the last
    14 days (or `days`, at most 91), their notes, and its freezes (its own and those for all
    habits)."""
    if not 1 <= days <= RECENT_DAYS_MAX:
        raise ValidationError(f"days must be between 1 and {RECENT_DAYS_MAX}")
    habit = get_habit(session, slug)
    clock = habit_clock(as_of, now)
    (item,) = habit_results(session, [habit], clock.today, clock)
    since = clock.today - timedelta(days=clock.today.weekday() + 7 * (HISTORY_WEEKS - 1))
    kept, judged = kept_last_4_weeks(item.periods, clock.today)
    recent = [
        item.day(clock.today - timedelta(days=offset))
        for offset in range(days)
        if clock.today - timedelta(days=offset) >= habit.first_day
    ]
    oldest = clock.today - timedelta(days=days - 1)
    return HabitDetail(
        view=habit_view(session, habit, on=clock.today),
        as_of=clock.today,
        current_streak=item.streak(),
        best_streak=best_streak(item.periods),
        kept_last_4_weeks=KeptFigure(kept, judged, share(kept, judged)),
        history=[result for result in item.periods if result.end >= since],
        recent=recent,
        freezes=list_freezes(session, habit_slug=habit.slug),
        notes=habit_notes(session, habit, since=oldest, until=clock.today),
    )


def load_habit_data(session: Session, last: date, since: date | None = None) -> HabitData | None:
    """One read of every feed the active habits judge from, through `last`: pass it to the
    calls of one answer so they share it. With `since`, the read starts where `habit_results`
    with that `since` needs it to. None when no active habit reads data."""
    habits = _active(session)
    if not habits:
        return None
    rules = _by_habit(session, HabitRule, [habit.id for habit in habits], HabitRule.starts_on)
    specs = [_spec(rule) for habit in habits for rule in rules[habit.id]]
    firsts = [
        habit.first_day
        for habit in habits
        if any(HabitCheck(rule.check) is HabitCheck.DATA for rule in rules[habit.id])
    ]
    if not firsts:
        return None
    reach = _reach(since) if since is not None else None
    return HabitData.load(session, _read_from(min(firsts), reach), last, _feeds(specs))


def habits_kept(
    session: Session,
    start: date,
    end: date,
    *,
    now: datetime | None = None,
    data: HabitData | None = None,
) -> KeptFigure:
    """Habits kept across active habits for `start`–`end` (brief §6), as on Home, This week, and
    the Week tab. `end` is judged as "today", so the same days a week earlier compare like for
    like: that week's last day counts only once it is Done, as today does."""
    figures = [
        figure for _, figure in habits_kept_by_habit(session, start, end, now=now, data=data)
    ]
    done = sum(figure.done for figure in figures)
    target = sum(figure.target for figure in figures)
    return KeptFigure(done, target, share(done, target))


def habits_kept_by_habit(
    session: Session,
    start: date,
    end: date,
    *,
    now: datetime | None = None,
    data: HabitData | None = None,
) -> list[tuple[Habit, KeptFigure]]:
    """Each active habit's part of Habits kept for `start`–`end`; they add up to the whole."""
    clock = habit_clock(end, now)
    out = []
    for item in habit_results(session, _active(session), end, clock, data, since=start):
        done, target = kept_counts(item.periods, start, end)
        out.append((item.habit, KeptFigure(done, target, share(done, target))))
    return out


def habits_by_day(
    session: Session,
    start: date,
    end: date,
    *,
    now: datetime | None = None,
    data: HabitData | None = None,
) -> list[DayCount]:
    """How many of each day's scheduled habits were done, from `start` to `end` ("today")."""
    clock = habit_clock(end, now)
    results = habit_results(session, _active(session), end, clock, data, since=start)
    days = (end - start).days + 1
    return [_count(results, start + timedelta(days=offset)) for offset in range(days)]


def habits_on(
    session: Session, day: date, *, today: date, now: datetime | None = None
) -> list[tuple[Habit, DayResult]]:
    """Each active habit scheduled on `day` with its result, judged as of `today`, Morning
    first: the habits `habits_by_day` counts, plus frozen ones."""
    clock = habit_clock(today, now)
    results = habit_results(session, _active(session), today, clock, since=day)
    days = [(item.habit, item.day(day)) for item in results]
    return [row for row in days if row[1].status is not DayStatus.NOT_SCHEDULED]


def _kept(results: Sequence[HabitResults], start: date, end: date) -> KeptFigure:
    done = target = 0
    for item in results:
        habit_done, habit_target = kept_counts(item.periods, start, end)
        done += habit_done
        target += habit_target
    return KeptFigure(done, target, share(done, target))


def _span_kept(results: Sequence[HabitResults], start: date, end: date, today: date) -> SpanKept:
    figure = _kept(results, start, min(end, today))
    return SpanKept(start, end, figure.done, figure.target, figure.share)


def _count(results: Sequence[HabitResults], day: date) -> DayCount:
    days = [item.day(day) for item in results]
    counted = [result for result in days if result.counts]
    return DayCount(day, sum(r.status is DayStatus.DONE for r in counted), len(counted))


def _active(session: Session) -> list[Habit]:
    habits = list_habits(session, include_archived=False)
    order = {value: index for index, value in enumerate(TIME_OF_DAY_ORDER)}
    return sorted(habits, key=lambda habit: (order[TimeOfDay(habit.time_of_day)], habit.name))


def _spec(rule: HabitRule) -> RuleSpec:
    return RuleSpec(
        starts_on=rule.starts_on,
        frequency=rule.frequency,
        check=rule.check,
        weekdays=frozenset(rule.weekdays) if rule.weekdays else None,
        times=rule.times,
        source=rule.source,
        source_ref=rule.source_ref,
        threshold=rule.threshold,
        value=rule.value,
    )


def _marks(
    session: Session, ids: list[int | None], reach: date | None
) -> dict[int | None, dict[date, HabitMarkResult]]:
    """Each habit's marks by day (from `reach` on, when given), as plain rows: years of ticks
    are thousands of them."""
    statement = select(HabitMark.habit_id, HabitMark.day, HabitMark.result).where(
        col(HabitMark.habit_id).in_(ids)
    )
    if reach is not None:
        statement = statement.where(col(HabitMark.day) >= reach)
    grouped: dict[int | None, dict[date, HabitMarkResult]] = defaultdict(dict)
    for habit_id, day, result in session.exec(statement):
        grouped[habit_id][day] = HabitMarkResult(result)
    return grouped


def _by_habit(
    session: Session, model: type[HabitRule], ids: list[int | None], order: Any
) -> dict[int | None, list[Any]]:
    grouped: dict[int | None, list[Any]] = defaultdict(list)
    for row in session.exec(select(model).where(col(model.habit_id).in_(ids)).order_by(order)):
        grouped[row.habit_id].append(row)
    return grouped
