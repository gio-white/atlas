"""The Rust engine and the Python rules must give the same answers (docs/architecture/native.md).

Each test makes up a stored world (habits with changing rules, marks, freezes, nights, screen
sessions, planned sessions, across a clock change) and asks both engines the same questions. The
seed is the test's id, so a failure repeats.
"""

import random
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlmodel import Session

from atlas.db import init_db
from atlas.db.models import (
    Habit,
    HabitFreeze,
    HabitMark,
    HabitRule,
    Metric,
    ScreenApp,
    ScreenCategory,
    ScreenDevice,
    ScreenSession,
    SleepSession,
    SleepSessionStage,
    Task,
    TimeBlock,
)
from atlas.domain import (
    Aggregation,
    Direction,
    HabitCheck,
    HabitFrequency,
    HabitMarkResult,
    HabitSource,
    ScreenJudgment,
    SleepStage,
    Source,
    TimeBlockStatus,
    ValueType,
)
from atlas.domain.habit_sources import SOURCES, SourceMeasure, SourceRef
from atlas.domain.habits import Clock
from atlas.native import engine
from atlas.services.habit_results import HabitResults, NativeHabitResults, habit_results

pytestmark = pytest.mark.skipif(
    engine() is None, reason="the Rust engine is not built (uv run atlas build-native)"
)

WORLDS = 24
ZONES = ("Europe/Rome", "America/New_York", "Asia/Kolkata")
# Both ranges hold the days the clocks change, in Rome and in New York.
FIRST_DAYS = (date(2026, 2, 20), date(2026, 9, 28))
LENGTH = 75


class World:
    def __init__(self, session: Session, seed: int) -> None:
        self.pick = random.Random(seed)
        self.session = session
        self.zone = ZoneInfo(ZONES[seed % len(ZONES)])
        self.first = FIRST_DAYS[seed % len(FIRST_DAYS)]
        self.today = self.first + timedelta(days=self.pick.randint(20, LENGTH))
        self.end = self.first + timedelta(days=LENGTH + 20)
        self._screen()
        self._sleep()
        self._planned()
        self.habits = [self._habit(number) for number in range(12)]
        self._freezes()
        session.commit()

    def at(self, day: date, minute: float) -> datetime:
        midnight = datetime.combine(day, time(), self.zone).astimezone(UTC)
        return midnight + timedelta(minutes=minute)

    def days(self) -> list[date]:
        return [self.first + timedelta(days=n) for n in range((self.today - self.first).days + 1)]

    def _screen(self) -> None:
        apps = []
        for slug, judgment in (("social", ScreenJudgment.WASTE), ("work", ScreenJudgment.USEFUL)):
            category = ScreenCategory(slug=slug, name=slug, judgment=judgment)
            self.session.add(category)
            self.session.flush()
            for number in range(2):
                metric = Metric(
                    slug=f"{slug}-{number}",
                    name=slug,
                    unit="min",
                    value_type=ValueType.DURATION,
                    aggregation=Aggregation.SUM,
                    direction=Direction.NEUTRAL,
                )
                self.session.add(metric)
                self.session.flush()
                app = ScreenApp(
                    slug=f"{slug}-{number}",
                    name=slug,
                    category_id=category.id,
                    metric_id=metric.id,
                )
                apps.append(app)
        self.session.add_all(apps)
        for number in range(self.pick.randint(0, 2)):
            behind = self.pick.choice([None, 0, 1, 5])
            through = None if behind is None else self.at(self.today - timedelta(days=behind), 700)
            self.session.add(
                ScreenDevice(slug=f"device-{number}", name="Device", complete_through=through)
            )
        self.session.flush()
        for day in self.days():
            for _ in range(self.pick.choice([0, 1, 3])):
                # Some cross midnight, and with it the hour the clocks change.
                start = self.at(day, self.pick.uniform(0, 1439))
                minutes = self.pick.uniform(1, 400)
                timed = self.pick.random() < 0.8
                self.session.add(
                    ScreenSession(
                        app_id=self.pick.choice(apps).id,
                        started_at=start if timed else None,
                        ended_at=start + timedelta(minutes=minutes) if timed else None,
                        minutes=minutes,
                        occurred_on=start.astimezone(self.zone).date(),
                        source=Source.API,
                    )
                )

    def _sleep(self) -> None:
        for day in self.days():
            if self.pick.random() < 0.15:
                continue
            start = self.at(day, self.pick.uniform(-180, 90))
            end = start + timedelta(minutes=self.pick.uniform(200, 560))
            night = SleepSession(
                started_at=start,
                ended_at=end,
                occurred_on=end.astimezone(self.zone).date(),
                source=Source.API,
            )
            self.session.add(night)
            self.session.flush()
            if self.pick.random() < 0.3:
                continue
            for stage in SleepStage:
                length = self.pick.uniform(5, 90)
                began = start + timedelta(minutes=self.pick.uniform(0, 100))
                self.session.add(
                    SleepSessionStage(
                        session_id=night.id,
                        stage=stage,
                        started_at=began,
                        ended_at=began + timedelta(minutes=length),
                    )
                )

    def _planned(self) -> None:
        task = Task(title="Write")
        self.session.add(task)
        self.session.flush()
        for day in self.days():
            for _ in range(self.pick.choice([0, 0, 1, 2])):
                start = self.at(day, self.pick.uniform(0, 1400))
                self.session.add(
                    TimeBlock(
                        task_id=task.id,
                        start_at=start,
                        end_at=start + timedelta(minutes=30),
                        status=self.pick.choice(list(TimeBlockStatus)),
                        created_at=self.at(day, self.pick.uniform(-600, 1400)),
                    )
                )

    def _habit(self, number: int) -> Habit:
        first = self.first + timedelta(days=self.pick.randint(0, 12))
        habit = Habit(slug=f"habit-{number}", name="Habit", first_day=first)
        self.session.add(habit)
        self.session.flush()
        starts = {first} | {
            first + timedelta(days=self.pick.randint(1, LENGTH))
            for _ in range(self.pick.choice([0, 0, 1, 3]))
        }
        for starts_on in sorted(starts):
            self.session.add(self._rule(habit, starts_on))
        for day in self.days():
            if day >= first and self.pick.random() < 0.4:
                result = self.pick.choice(
                    [HabitMarkResult.DONE, HabitMarkResult.DONE, HabitMarkResult.NOT_DONE]
                )
                self.session.add(HabitMark(habit_id=habit.id, day=day, result=result))
        return habit

    def _rule(self, habit: Habit, starts_on: date) -> HabitRule:
        frequency = self.pick.choice(list(HabitFrequency))
        rule = HabitRule(
            habit_id=habit.id, starts_on=starts_on, frequency=frequency, check=HabitCheck.MANUAL
        )
        if frequency is HabitFrequency.SPECIFIC_DAYS:
            rule.weekdays = sorted(self.pick.sample(range(1, 8), self.pick.randint(1, 5)))
        elif frequency is not HabitFrequency.EVERY_DAY:
            rule.times = self.pick.randint(1, 6)
        if self.pick.random() < 0.75:
            spec = SOURCES[self.pick.choice(list(HabitSource))]
            rule.check = HabitCheck.DATA
            rule.source = spec.source
            rule.threshold = self.pick.choice(spec.thresholds)
            top = 1439 if spec.measure is SourceMeasure.TIME_OF_DAY else 500
            rule.value = float(self.pick.randint(0, top))
            if spec.ref is SourceRef.CATEGORY:
                rule.source_ref = self.pick.choice(["social", "work", "gone"])
            elif spec.ref is SourceRef.APP:
                rule.source_ref = self.pick.choice(["social-0", "work-1", "gone"])
        return rule

    def _freezes(self) -> None:
        for _ in range(self.pick.randint(0, 5)):
            start = self.first + timedelta(days=self.pick.randint(0, LENGTH))
            self.session.add(
                HabitFreeze(
                    habit_id=self.pick.choice([None, self.pick.choice(self.habits).id]),
                    start_on=start,
                    end_on=start + timedelta(days=self.pick.randint(0, 9)),
                )
            )


def answers(results, world: World, last: date, since: date | None) -> list[object]:
    """Everything the screens and challenges ask of one habit."""
    start = since or world.first
    out: list[object] = [results.streak(), results.streak_settled(), results.best_streak()]
    out.append(results.history(start))
    out.append(results.kept_last_4_weeks(world.today))
    day = start
    while day <= last:
        out += [results.day(day), results.progress(day)]
        week = day + timedelta(days=6)
        out.append(results.kept_counts(day, week))
        out.append(results.target(day, week, world.today))
        out.append(results.target(day, day + timedelta(days=30), world.today))
        day += timedelta(days=1)
    for length in (1, 7, 24):
        # A challenge reads its habits through its last day, so ask for windows inside the read.
        ends_on = last
        starts_on = max(start, last - timedelta(days=length))
        out.append(results.challenge_part(starts_on, ends_on))
    return out


@pytest.mark.parametrize("seed", range(WORLDS))
def test_both_engines_give_the_same_answers(seed: int, monkeypatch, tmp_path):
    monkeypatch.setenv("ATLAS_TZ", ZONES[seed % len(ZONES)])
    with Session(init_db(tmp_path / "atlas.db")) as session:
        world = World(session, seed)
        clock = Clock(today=world.today, now_minute=world.pick.uniform(0, 1439))
        recent = world.today - timedelta(days=world.pick.randint(0, 40))
        cases = [
            (world.today, None),
            (world.end, None),
            (world.today, recent),
            (world.end, recent),
            (world.first - timedelta(days=3), None),
        ]
        for last, since in cases:
            monkeypatch.setenv("ATLAS_NATIVE", "off")
            python = habit_results(session, world.habits, last, clock, since=since)
            monkeypatch.delenv("ATLAS_NATIVE")
            rust = habit_results(session, world.habits, last, clock, since=since)
            assert all(isinstance(item, HabitResults) for item in python)
            assert all(isinstance(item, NativeHabitResults) for item in rust)
            for expected, given in zip(python, rust, strict=True):
                where = f"{expected.habit.slug}, through {last}, since {since}"
                wanted = answers(expected, world, last, since)
                assert answers(given, world, last, since) == wanted, where
