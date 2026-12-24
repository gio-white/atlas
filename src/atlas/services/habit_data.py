"""What data habits read: one reading per day from sleep, screen time, or sessions (habits
brief §2, §3). Read only: nothing here writes to any other part of Atlas.

`HabitData.load` reads every feed once for a range of days; `HabitData.reading` then answers
one rule and day. Adding a source later means a `HabitSource` member, its entry in
`habit_sources.SOURCES`, and a branch here.
"""

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, tzinfo
from typing import Any

from sqlmodel import Session, col, select

from atlas.db.models import ScreenDevice, TimeBlock
from atlas.domain import NightReading, ScreenJudgment, TimeBlockStatus
from atlas.domain.enums import HabitSource
from atlas.domain.habit_sources import SourceFeed, source_spec
from atlas.domain.habits import MINUTES_IN_DAY, NO_READING, Reading, RuleSpec
from atlas.domain.instants import as_utc, day_bounds, naive_day_range
from atlas.native import engine
from atlas.services.native_rows import midnights, raw_rows
from atlas.services.screen import screen_minutes, screen_minutes_query
from atlas.services.sleep import night_queries, sleep_night_readings
from atlas.settings import load_settings


@dataclass(slots=True)
class ScreenDay:
    """A day's screen minutes by what a rule can ask for."""

    total: float = 0.0
    bad: float = 0.0
    categories: dict[str, float] = field(default_factory=dict)
    apps: dict[str, float] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class HabitData:
    """Every feed's facts for `start`–`end`, ready to answer `reading(rule, day)`."""

    start: date
    end: date
    timezone: tzinfo
    nights: dict[date, NightReading]
    screen: dict[date, ScreenDay]
    complete_through: tuple[datetime, ...]
    """Each active device's "complete up to" time; a device that never reported is not there."""
    devices: int
    """Active devices. Screen time is complete for a day only when every one covers it."""
    planned: dict[date, float]
    """The earliest a session on that day was created, in minutes after its local midnight
    (negative when created on an earlier day)."""
    feeds: frozenset[SourceFeed] = frozenset(SourceFeed)
    """The feeds read; the others are left empty."""

    @classmethod
    def load(
        cls,
        session: Session,
        start: date,
        end: date,
        feeds: frozenset[SourceFeed] = frozenset(SourceFeed),
    ) -> "HabitData":
        """Read `feeds` (all of them by default) for `start`–`end`. A habit page reads only its
        own source: years of sleep stages cost nothing to a screen-time habit."""
        timezone = load_settings().timezone
        devices = session.exec(
            select(ScreenDevice).where(col(ScreenDevice.archived_at).is_(None))
        ).all()
        return cls(
            start=start,
            end=end,
            timezone=timezone,
            nights=(
                sleep_night_readings(session, start, end, asleep=SourceFeed.SLEEP_STAGES in feeds)
                if feeds & {SourceFeed.SLEEP, SourceFeed.SLEEP_STAGES}
                else {}
            ),
            screen=_screen_days(session, start, end) if SourceFeed.SCREEN in feeds else {},
            complete_through=tuple(
                as_utc(device.complete_through)
                for device in devices
                if device.complete_through is not None
            ),
            devices=len(devices),
            planned=_planned(session, start, end, timezone) if SourceFeed.SESSIONS in feeds else {},
            feeds=feeds,
        )

    def covers(
        self, start: date, end: date, feeds: frozenset[SourceFeed] = frozenset(SourceFeed)
    ) -> bool:
        """Whether this load holds every day from `start` to `end` of `feeds`; a wider load
        answers those days exactly as a load of just them would."""
        return self.start <= start and end <= self.end and feeds <= self.feeds

    def reading(self, rule: RuleSpec, day: date) -> Reading:
        if rule.source is None:
            return NO_READING
        source = HabitSource(rule.source)
        match source_spec(source).feed:
            case SourceFeed.SLEEP | SourceFeed.SLEEP_STAGES:
                return self._sleep(source, day)
            case SourceFeed.SCREEN:
                return self._screen(source, rule.source_ref, day)
            case SourceFeed.SESSIONS:
                return Reading(self.planned.get(day), complete=True, received=True)

    def _sleep(self, source: HabitSource, day: date) -> Reading:
        """A night belongs to the day you wake up (brief §2); once it arrives it is final."""
        night = self.nights.get(day)
        if night is None:
            return NO_READING
        match source:
            case HabitSource.WAKE_TIME:
                value = night.wake_offset % MINUTES_IN_DAY
            case HabitSource.BEDTIME:
                value = night.bed_offset % MINUTES_IN_DAY
            case _:
                value = night.asleep_minutes
        return Reading(value, complete=True, received=True)

    def _screen(self, source: HabitSource, ref: str | None, day: date) -> Reading:
        """All devices together. A day is complete only when every active device has sent data
        covering the whole day; with no active device it never is (brief §3)."""
        totals = self.screen.get(day)
        day_start, day_end = day_bounds(day, self.timezone)
        reported = self.complete_through
        complete = 0 < self.devices == len(reported) and min(reported) >= day_end
        received = totals is not None or (len(reported) > 0 and max(reported) > day_start)
        if not received:
            return NO_READING
        totals = totals or ScreenDay()
        match source:
            case HabitSource.SCREEN_BAD_APPS:
                value = totals.bad
            case HabitSource.SCREEN_CATEGORY:
                value = totals.categories.get(ref or "", 0.0)
            case HabitSource.SCREEN_APP:
                value = totals.apps.get(ref or "", 0.0)
            case _:
                value = totals.total
        return Reading(value, complete=complete, received=True)


@dataclass(frozen=True, slots=True)
class NativeHabitData:
    """The same feeds read into the Rust engine, which answers each day's reading itself."""

    start: date
    end: date
    feeds_core: Any
    """The engine's `Feeds`."""
    feeds: frozenset[SourceFeed]

    def covers(self, start: date, end: date, feeds: frozenset[SourceFeed]) -> bool:
        return self.start <= start and end <= self.end and feeds <= self.feeds


AnyData = HabitData | NativeHabitData


def load_data(session: Session, start: date, end: date, feeds: frozenset[SourceFeed]) -> AnyData:
    """Read `feeds` for `start`–`end` for the engine in use."""
    if engine() is None:
        return HabitData.load(session, start, end, feeds)
    return NativeHabitData(start, end, load_feeds(session, start, end, feeds), feeds)


def load_feeds(session: Session, start: date, end: date, feeds: frozenset[SourceFeed]) -> Any:
    """The Rust engine's `Feeds` for `start`–`end`. Only call it when `engine()` is there."""
    native = engine()
    assert native is not None
    timezone = load_settings().timezone
    nights, stages = night_queries(start, end)
    asleep = SourceFeed.SLEEP_STAGES in feeds
    complete_through = raw_rows(
        session,
        select(ScreenDevice.complete_through).where(col(ScreenDevice.archived_at).is_(None)),
    )
    return native.Feeds(
        start.toordinal(),
        midnights(start, end, timezone),
        raw_rows(session, nights) if asleep or SourceFeed.SLEEP in feeds else [],
        raw_rows(session, stages) if asleep else None,
        raw_rows(session, screen_minutes_query(start, end)) if SourceFeed.SCREEN in feeds else [],
        [through for (through,) in complete_through if through is not None],
        len(complete_through),
        raw_rows(session, _planned_query(start, end, timezone))
        if SourceFeed.SESSIONS in feeds
        else [],
    )


def _screen_days(session: Session, start: date, end: date) -> dict[date, ScreenDay]:
    days: dict[date, ScreenDay] = defaultdict(ScreenDay)
    for item in screen_minutes(session, start=start, end=end):
        for day, minutes in item.by_day.items():
            if not start <= day <= end:
                continue
            totals = days[day]
            totals.total += minutes
            if item.judgment is ScreenJudgment.WASTE:
                totals.bad += minutes
            totals.categories[item.category_slug] = (
                totals.categories.get(item.category_slug, 0.0) + minutes
            )
            totals.apps[item.app_slug] = totals.apps.get(item.app_slug, 0.0) + minutes
    return dict(days)


def _planned(session: Session, start: date, end: date, timezone: tzinfo) -> dict[date, float]:
    """Sessions planned: any session on the day, created at any time; cancelled ones do not
    count, done and "didn't happen" ones do (habits plan, assumptions)."""
    blocks = session.exec(_planned_query(start, end, timezone)).all()
    earliest: dict[date, float] = {}
    for start_at, created_at in blocks:
        day = as_utc(start_at).astimezone(timezone).date()
        midnight, _ = day_bounds(day, timezone)
        minute = (as_utc(created_at) - midnight).total_seconds() / 60
        earliest[day] = min(earliest.get(day, minute), minute)
    return earliest


def _planned_query(start: date, end: date, timezone: tzinfo) -> Any:
    first, last = naive_day_range(start, end, timezone)
    return select(TimeBlock.start_at, TimeBlock.created_at).where(
        col(TimeBlock.start_at) >= first,
        col(TimeBlock.start_at) < last,
        TimeBlock.status != TimeBlockStatus.CANCELLED,
    )
