"""Request and response bodies for the challenge endpoints."""

from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field

from atlas.api.days import Day
from atlas.api.quest_schemas import ItemRefOut
from atlas.api.schemas import HabitRuleIn
from atlas.domain import (
    ChallengeDifficulty,
    ChallengeState,
    ChallengeTier,
    ChallengeTotalKind,
    HabitCheck,
    HabitFrequency,
    HabitSource,
    HabitThreshold,
    TimeOfDay,
)
from atlas.domain.habits import Pace
from atlas.domain.quests import QuestKind


class _Read(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class _Write(BaseModel):
    model_config = ConfigDict(extra="forbid")


# --- Responses -------------------------------------------------------------------------------


class TierOut(_Read):
    tier: ChallengeTier
    threshold: int


class ChallengeHabitOut(_Read):
    slug: str
    name: str
    archived: bool
    made_for_challenge: bool
    done: float
    target: float
    expected: float
    completion: float | None


class ChallengeTotalOut(_Read):
    id: int
    kind: ChallengeTotalKind
    label: str
    value: float
    target: float
    expected: float
    completion: float | None
    unit: str | None
    metric: str | None
    item: ItemRefOut | None


class ChallengeOut(_Read):
    id: int
    template: str | None
    author: str | None
    title: str
    description: str | None
    badge: str
    difficulty: ChallengeDifficulty
    tiers: list[TierOut]
    reward: str | None
    starts_on: date
    ends_on: date
    days: int
    day: int
    days_left: int
    state: ChallengeState
    completion: float | None
    expected: float | None
    pace: Pace | None
    tier: ChallengeTier | None
    next_tier: TierOut | None
    habits: list[ChallengeHabitOut]
    totals: list[ChallengeTotalOut]
    locked: bool
    abandoned_at: datetime | None
    created_at: datetime


class ChallengesOut(_Read):
    as_of: date
    challenges: list[ChallengeOut]


class CatalogHabitOut(_Read):
    key: str
    name: str
    frequency: HabitFrequency
    check: HabitCheck
    times: int | None
    weekdays: list[int] | None
    source: HabitSource | None
    threshold: HabitThreshold | None
    value: float | None
    time_of_day: TimeOfDay


class CatalogTotalOut(_Read):
    key: str
    kind: ChallengeTotalKind
    label: str
    target: float
    metric: str | None
    unit: str | None


class CatalogEntryOut(_Read):
    key: str
    title: str
    description: str
    author: str
    badge: str
    difficulty: ChallengeDifficulty
    days: int
    tiers: list[TierOut]
    habits: list[CatalogHabitOut]
    totals: list[CatalogTotalOut]
    joined: int | None
    """Your upcoming or running challenge from this entry, if there is one."""


# --- Requests --------------------------------------------------------------------------------


class QuestItemIn(_Write):
    kind: QuestKind
    id: int


class ChallengeJoin(_Write):
    starts_on: Day | None = None
    reward: str | None = None
    use_habits: dict[str, str] = Field(default_factory=dict)
    """Catalog habit key → the slug of your habit that counts instead of a new one."""
    session_items: dict[str, QuestItemIn] = Field(default_factory=dict)
    """Session total key → the quest item whose sessions count (every session without one)."""


class NewHabitIn(_Write):
    name: str
    time_of_day: TimeOfDay = TimeOfDay.ANYTIME
    rule: HabitRuleIn


class ChallengeTotalIn(_Write):
    kind: ChallengeTotalKind
    label: str
    target: float
    metric: str | None = None
    item: QuestItemIn | None = None


class ChallengeCreate(_Write):
    title: str
    description: str | None = None
    reward: str | None = None
    badge: str = "star"
    difficulty: ChallengeDifficulty = ChallengeDifficulty.NORMAL
    tiers: list[int]
    starts_on: Day
    ends_on: Day
    habits: list[str] = Field(default_factory=list)
    """Slugs of your habits that count."""
    new_habits: list[NewHabitIn] = Field(default_factory=list)
    totals: list[ChallengeTotalIn] = Field(default_factory=list)


class ChallengeUpdate(_Write):
    """Before the start every field can change; after it only title, description, reward."""

    title: str | None = None
    description: str | None = None
    reward: str | None = None
    badge: str | None = None
    difficulty: ChallengeDifficulty | None = None
    tiers: list[int] | None = None
    starts_on: Day | None = None
    ends_on: Day | None = None
