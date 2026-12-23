"""One habit's results over its days, by either engine: the Python rules (`domain.habits`) or the
Rust ones (`atlas.native`), which answer the same and are chosen when built. The screens
(`habit_views`) and challenges ask these for figures and never see which one worked them out."""

from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta
from types import ModuleType
from typing import Any

from sqlmodel import Session, col, select

from atlas.db.models import Habit, HabitFreeze, HabitMark, HabitRule
from atlas.domain import HabitMarkResult, Period
from atlas.domain.buckets import bucket_for
from atlas.domain.challenges import HabitPart, Part, habit_part
from atlas.domain.enums import HabitCheck
from atlas.domain.habit_sources import SourceFeed, source_spec
from atlas.domain.habits import (
    Clock,
    DayReason,
    DayResult,
    DayStatus,
    HabitFacts,
    Pace,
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
)
from atlas.native import engine
from atlas.services.habit_data import AnyData, HabitData, NativeHabitData, load_data
from atlas.services.native_rows import raw_rows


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

    def best_streak(self) -> int:
        return best_streak(self.periods)

    def progress(self, day: date) -> PeriodProgress | None:
        for result in self.periods:
            if result.period is not Period.DAY and result.start <= day <= result.end:
                return PeriodProgress(result.period, result.done, result.target)
        return None

    def kept_last_4_weeks(self, today: date) -> tuple[int, int]:
        return kept_last_4_weeks(self.periods, today)

    def kept_counts(self, start: date, end: date) -> tuple[int, int]:
        return kept_counts(self.periods, start, end)

    def target(self, start: date, end: date, today: date) -> PeriodTarget | None:
        return period_target(self.periods, start, end, today)

    def history(self, since: date) -> list[PeriodResult]:
        """The periods that end on or after `since`, oldest first."""
        return [result for result in self.periods if result.end >= since]

    def challenge_part(self, starts_on: date, ends_on: date) -> HabitPart:
        return habit_part(self.facts, starts_on, ends_on, self.clock)


@dataclass(frozen=True, slots=True)
class NativeHabitResults:
    """`HabitResults` worked out in Rust: the same methods over a `Run`, which turns only the
    days and periods asked for into Python values."""

    habit: Habit
    facts: HabitFacts
    """The rules alone (no marks or readings: the run has them), for the streak's unit."""
    clock: Clock
    run: Any
    since: date | None = None

    def day(self, day: date) -> DayResult:
        return _day(self.run.day(day.toordinal()))

    def streak(self) -> Streak:
        return Streak(self.run.current_streak(), self.facts.rule_on(self.clock.today).period)

    def streak_settled(self) -> bool:
        if self.since is None or self.since <= self.facts.first_day:
            return True
        return self.run.any_missed()

    def best_streak(self) -> int:
        return self.run.best_streak()

    def progress(self, day: date) -> PeriodProgress | None:
        found = self.run.progress(day.toordinal())
        return None if found is None else PeriodProgress(Period(found[0]), found[1], found[2])

    def kept_last_4_weeks(self, today: date) -> tuple[int, int]:
        return self.run.kept_last_4_weeks(today.toordinal())

    def kept_counts(self, start: date, end: date) -> tuple[int, int]:
        return self.run.kept_counts(start.toordinal(), end.toordinal())

    def target(self, start: date, end: date, today: date) -> PeriodTarget | None:
        found = self.run.target(start.toordinal(), end.toordinal(), today.toordinal())
        if found is None:
            return None
        period, done, target, expected, left, pace, extra = found
        return PeriodTarget(Period(period), done, target, expected, left, Pace(pace), extra)

    def history(self, since: date) -> list[PeriodResult]:
        return [
            PeriodResult(
                Period(period),
                date.fromordinal(start),
                date.fromordinal(end),
                target,
                done,
                PeriodState(state),
                tuple(_day(day) for day in days),
            )
            for period, start, end, target, done, state, days in self.run.history(since.toordinal())
        ]

    def challenge_part(self, starts_on: date, ends_on: date) -> HabitPart:
        done, target, expected, waiting = self.run.challenge_part(
            starts_on.toordinal(), ends_on.toordinal()
        )
        return HabitPart(Part(done, target, expected), waiting)


AnyResults = HabitResults | NativeHabitResults


@dataclass(slots=True)
class _Stored:
    """What the habits asked for have stored, however it is then worked out."""

    specs: dict[int | None, tuple[RuleSpec, ...]]
    shared: list[tuple[date, date]] = field(default_factory=list)
    """Freezes for every habit."""
    own: dict[int | None, list[tuple[date, date]]] = field(
        default_factory=lambda: defaultdict(list)
    )

    def freezes(self, habit: Habit) -> tuple[tuple[date, date], ...]:
        return tuple(self.shared + self.own[habit.id])


def habit_results(
    session: Session,
    habits: Sequence[Habit],
    last: date,
    clock: Clock,
    data: AnyData | None = None,
    since: date | None = None,
) -> Sequence[AnyResults]:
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
    rules = _rules(session, ids)
    stored = _Stored({habit.id: tuple(_spec(rule) for rule in rules[habit.id]) for habit in habits})
    freezes = session.exec(select(HabitFreeze.habit_id, HabitFreeze.start_on, HabitFreeze.end_on))
    for habit_id, start_on, end_on in freezes:
        (stored.shared if habit_id is None else stored.own[habit_id]).append((start_on, end_on))
    data_first = [
        _read_from(habit.first_day, reach)
        for habit in habits
        if any(spec.check is HabitCheck.DATA for spec in stored.specs[habit.id])
    ]
    feeds = _feeds(spec for habit in habits for spec in stored.specs[habit.id])
    native = engine()
    if not data_first:
        data = None
    elif (
        data is None
        or isinstance(data, NativeHabitData) is (native is None)
        or not data.covers(min(data_first), last, feeds)
    ):
        data = load_data(session, min(data_first), last, feeds)
    if native is not None and not isinstance(data, HabitData):
        return _native(native, session, habits, stored, last, clock, data, since, reach)
    assert not isinstance(data, NativeHabitData)
    return _python(session, habits, stored, last, clock, data, since, reach)


def _python(
    session: Session,
    habits: Sequence[Habit],
    stored: _Stored,
    last: date,
    clock: Clock,
    data: HabitData | None,
    since: date | None,
    reach: date | None,
) -> list[HabitResults]:
    marks = _marks(session, [habit.id for habit in habits], reach)
    out: list[HabitResults] = []
    for habit in habits:
        bare = HabitFacts(first_day=habit.first_day, rules=stored.specs[habit.id])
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
            freezes=stored.freezes(habit),
            readings=readings,
        )
        out.append(HabitResults(habit, facts, clock, periods(facts, last, clock, since), since))
    return out


def _native(
    native: ModuleType,
    session: Session,
    habits: Sequence[Habit],
    stored: _Stored,
    last: date,
    clock: Clock,
    data: NativeHabitData | None,
    since: date | None,
    reach: date | None,
) -> list[NativeHabitResults]:
    marks = native.Marks(_mark_rows(session, [habit.id for habit in habits], reach))
    out: list[NativeHabitResults] = []
    for habit in habits:
        specs = stored.specs[habit.id]
        run = native.Run(
            marks,
            None if data is None else data.feeds_core,
            habit.id,
            habit.first_day.toordinal(),
            [_rule_row(spec) for spec in specs],
            [(start.toordinal(), end.toordinal()) for start, end in stored.freezes(habit)],
            _read_from(habit.first_day, reach).toordinal(),
            last.toordinal(),
            clock.today.toordinal(),
            clock.now_minute,
            None if since is None else since.toordinal(),
        )
        facts = HabitFacts(first_day=habit.first_day, rules=specs)
        out.append(NativeHabitResults(habit, facts, clock, run, since))
    return out


def load_data_for(
    session: Session, habits: Sequence[Habit], last: date, since: date | None = None
) -> AnyData | None:
    """One read of every feed `habits` judge from, through `last`: pass it to the calls of one
    answer so they share it. With `since`, the read starts where `habit_results` with that
    `since` needs it to. None when no habit reads data."""
    if not habits:
        return None
    rules = _rules(session, [habit.id for habit in habits])
    specs = [_spec(rule) for habit in habits for rule in rules[habit.id]]
    firsts = [
        habit.first_day
        for habit in habits
        if any(HabitCheck(rule.check) is HabitCheck.DATA for rule in rules[habit.id])
    ]
    if not firsts:
        return None
    reach = _reach(since) if since is not None else None
    return load_data(session, _read_from(min(firsts), reach), last, _feeds(specs))


def _day(row: tuple[int, str, str | None, float | None]) -> DayResult:
    day, status, reason, value = row
    return DayResult(
        date.fromordinal(day),
        DayStatus(status),
        None if reason is None else DayReason(reason),
        value,
    )


def _rule_row(spec: RuleSpec) -> tuple[Any, ...]:
    return (
        spec.starts_on.toordinal(),
        spec.frequency,
        spec.check,
        None if spec.weekdays is None else list(spec.weekdays),
        spec.times,
        spec.source,
        spec.source_ref,
        spec.threshold,
        spec.value,
    )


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


def _mark_rows(
    session: Session, ids: list[int | None], reach: date | None
) -> list[tuple[int, str, str]]:
    """The habits' marks as SQLite stores them, from `reach` on when given."""
    statement = select(HabitMark.habit_id, HabitMark.day, HabitMark.result).where(
        col(HabitMark.habit_id).in_(ids)
    )
    if reach is not None:
        statement = statement.where(col(HabitMark.day) >= reach)
    return raw_rows(session, statement)


def _marks(
    session: Session, ids: list[int | None], reach: date | None
) -> dict[int | None, dict[date, HabitMarkResult]]:
    """Each habit's marks by day (from `reach` on, when given), as plain rows: years of ticks
    are thousands of them."""
    grouped: dict[int | None, dict[date, HabitMarkResult]] = defaultdict(dict)
    for habit_id, day, result in _mark_rows(session, ids, reach):
        grouped[habit_id][date.fromisoformat(day)] = HabitMarkResult[result]
    return grouped


def _rules(session: Session, ids: list[int | None]) -> dict[int | None, list[HabitRule]]:
    grouped: dict[int | None, list[HabitRule]] = defaultdict(list)
    statement = select(HabitRule).where(col(HabitRule.habit_id).in_(ids))
    for row in session.exec(statement.order_by(col(HabitRule.starts_on))):
        grouped[row.habit_id].append(row)
    return grouped
