"""The challenges Atlas offers to join. Pure data.

Each entry is a template: its author sets the habits, running totals, length, difficulty,
badge, and tiers. Joining copies it into a challenge of your own (`services/challenges.py`), so
changing an entry here never changes a challenge already under way. A shared or community
catalog would add entries with another author; the challenge keeps the entry's key either way.
"""

from dataclasses import dataclass

from atlas.domain.enums import (
    ChallengeDifficulty,
    ChallengeTotalKind,
    HabitCheck,
    HabitFrequency,
    HabitSource,
    HabitThreshold,
    TimeOfDay,
    ValueType,
)

ATLAS_AUTHOR = "Atlas"


@dataclass(frozen=True, slots=True)
class CatalogHabit:
    """A habit the challenge asks for. Joining creates it, unless you count a habit you have."""

    key: str
    name: str
    frequency: HabitFrequency
    check: HabitCheck = HabitCheck.MANUAL
    times: int | None = None
    weekdays: tuple[int, ...] | None = None
    source: HabitSource | None = None
    threshold: HabitThreshold | None = None
    value: float | None = None
    time_of_day: TimeOfDay = TimeOfDay.ANYTIME


@dataclass(frozen=True, slots=True)
class CatalogMetric:
    """The metric a metric total adds up; joining uses yours with this slug or creates it."""

    slug: str
    name: str
    value_type: ValueType
    unit: str | None = None


@dataclass(frozen=True, slots=True)
class CatalogTotal:
    key: str
    kind: ChallengeTotalKind
    label: str
    target: float
    """Minutes for session time; the metric's unit otherwise."""
    metric: CatalogMetric | None = None


@dataclass(frozen=True, slots=True)
class CatalogChallenge:
    key: str
    title: str
    description: str
    badge: str
    difficulty: ChallengeDifficulty
    days: int
    tiers: tuple[int, ...]
    habits: tuple[CatalogHabit, ...] = ()
    totals: tuple[CatalogTotal, ...] = ()
    author: str = ATLAS_AUTHOR


CATALOG: tuple[CatalogChallenge, ...] = (
    CatalogChallenge(
        key="screen-detox",
        title="Screen detox",
        description="A week with at most 2 hours of screen time a day.",
        badge="leaf",
        difficulty=ChallengeDifficulty.EASY,
        days=7,
        tiers=(70, 85, 100),
        habits=(
            CatalogHabit(
                key="screen",
                name="Screen time at most 2h",
                frequency=HabitFrequency.EVERY_DAY,
                check=HabitCheck.DATA,
                source=HabitSource.SCREEN_TOTAL,
                threshold=HabitThreshold.AT_MOST,
                value=120,
            ),
        ),
    ),
    CatalogChallenge(
        key="early-riser",
        title="Early riser",
        description="Three weeks of getting up before 7:00.",
        badge="sunrise",
        difficulty=ChallengeDifficulty.NORMAL,
        days=21,
        tiers=(70, 85, 100),
        habits=(
            CatalogHabit(
                key="wake",
                name="Up before 7:00",
                frequency=HabitFrequency.EVERY_DAY,
                check=HabitCheck.DATA,
                source=HabitSource.WAKE_TIME,
                threshold=HabitThreshold.BEFORE,
                value=7 * 60,
                time_of_day=TimeOfDay.MORNING,
            ),
        ),
    ),
    CatalogChallenge(
        key="read-every-day",
        title="Read every day",
        description="A month of reading, a little every day.",
        badge="book",
        difficulty=ChallengeDifficulty.NORMAL,
        days=30,
        tiers=(70, 80, 90, 100),
        habits=(
            CatalogHabit(
                key="read",
                name="Read 20 minutes",
                frequency=HabitFrequency.EVERY_DAY,
                time_of_day=TimeOfDay.EVENING,
            ),
        ),
    ),
    CatalogChallenge(
        key="move-three-times",
        title="Move three times a week",
        description="Four weeks with three workouts each.",
        badge="run",
        difficulty=ChallengeDifficulty.NORMAL,
        days=28,
        tiers=(75, 100),
        habits=(
            CatalogHabit(
                key="workout",
                name="Workout",
                frequency=HabitFrequency.TIMES_A_WEEK,
                times=3,
            ),
        ),
    ),
    CatalogChallenge(
        key="sleep-reset",
        title="Sleep reset",
        description="Two weeks in bed by 23:30 with at least 7 hours asleep.",
        badge="moon",
        difficulty=ChallengeDifficulty.HARD,
        days=14,
        tiers=(60, 80, 90, 100),
        habits=(
            CatalogHabit(
                key="bedtime",
                name="In bed by 23:30",
                frequency=HabitFrequency.EVERY_DAY,
                check=HabitCheck.DATA,
                source=HabitSource.BEDTIME,
                threshold=HabitThreshold.BEFORE,
                value=23 * 60 + 30,
                time_of_day=TimeOfDay.EVENING,
            ),
            CatalogHabit(
                key="asleep",
                name="Asleep at least 7h",
                frequency=HabitFrequency.EVERY_DAY,
                check=HabitCheck.DATA,
                source=HabitSource.TIME_ASLEEP,
                threshold=HabitThreshold.AT_LEAST,
                value=7 * 60,
                time_of_day=TimeOfDay.MORNING,
            ),
        ),
    ),
    CatalogChallenge(
        key="deep-work-sprint",
        title="Deep work sprint",
        description="Twenty hours of focused sessions in two weeks, planned each morning.",
        badge="bolt",
        difficulty=ChallengeDifficulty.HARD,
        days=14,
        tiers=(60, 80, 100),
        habits=(
            CatalogHabit(
                key="plan",
                name="A session planned before 12:00",
                frequency=HabitFrequency.EVERY_DAY,
                check=HabitCheck.DATA,
                source=HabitSource.SESSIONS_PLANNED,
                threshold=HabitThreshold.BEFORE,
                value=12 * 60,
                time_of_day=TimeOfDay.MORNING,
            ),
        ),
        totals=(
            CatalogTotal(
                key="focus",
                kind=ChallengeTotalKind.SESSION_MINUTES,
                label="Focused sessions",
                target=20 * 60,
            ),
        ),
    ),
    CatalogChallenge(
        key="thousand-pushups",
        title="1,000 push-ups",
        description="A thousand push-ups in a month, logged as you go.",
        badge="flame",
        difficulty=ChallengeDifficulty.EPIC,
        days=30,
        tiers=(50, 75, 100),
        totals=(
            CatalogTotal(
                key="pushups",
                kind=ChallengeTotalKind.METRIC_SUM,
                label="Push-ups",
                target=1000,
                metric=CatalogMetric(
                    slug="pushups", name="Push-ups", value_type=ValueType.COUNT, unit="reps"
                ),
            ),
        ),
    ),
)


def catalog_entry(key: str) -> CatalogChallenge | None:
    return next((entry for entry in CATALOG if entry.key == key), None)
