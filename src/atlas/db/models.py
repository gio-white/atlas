from datetime import UTC, date, datetime, time

from sqlalchemy import JSON, CheckConstraint, Column, Index, LargeBinary, UniqueConstraint, text
from sqlmodel import Field, SQLModel

from atlas.domain import (
    Aggregation,
    ChallengeDifficulty,
    ChallengeTotalKind,
    Comparator,
    Direction,
    HabitCheck,
    HabitFlag,
    HabitFrequency,
    HabitMarkResult,
    HabitSource,
    HabitThreshold,
    LibraryKind,
    LibraryStatus,
    MetricOrigin,
    Period,
    QuestStatus,
    ScreenBudgetTargetKind,
    ScreenJudgment,
    SleepStage,
    Source,
    TaskPriority,
    TaskStatus,
    TimeBlockProvider,
    TimeBlockStatus,
    TimeOfDay,
    ValueType,
)
from atlas.domain.capture import CaptureSource, CaptureStatus, ItemKind, ItemState, PlaceKind
from atlas.domain.phone import HealthKind


class Metric(SQLModel, table=True):
    __tablename__ = "metric"

    id: int | None = Field(default=None, primary_key=True)
    slug: str = Field(unique=True, index=True)
    name: str
    value_type: ValueType
    unit: str | None = None
    aggregation: Aggregation
    direction: Direction
    origin: MetricOrigin = MetricOrigin.MANUAL
    archived_at: datetime | None = None


class Entry(SQLModel, table=True):
    __tablename__ = "entry"
    __table_args__ = (Index("ix_entry_metric_id_occurred_on", "metric_id", "occurred_on"),)

    id: int | None = Field(default=None, primary_key=True)
    metric_id: int = Field(foreign_key="metric.id")
    occurred_on: date
    occurred_at: datetime | None = None
    value_num: float | None = None
    value_bool: bool | None = None
    value_text: str | None = None
    note: str | None = None
    source: Source
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class Habit(SQLModel, table=True):
    """Something you do again and again. Its schedule and check live in `habit_rule` versions;
    name and time of day are not versioned (habits brief §5)."""

    __tablename__ = "habit"

    id: int | None = Field(default=None, primary_key=True)
    slug: str = Field(unique=True, index=True)
    name: str
    time_of_day: TimeOfDay = TimeOfDay.ANYTIME
    first_day: date
    archived_at: datetime | None = None
    flag: HabitFlag | None = None
    """Your own flag (Priority, Watch, Steady), set from the habit's menu; never judged."""
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class HabitRule(SQLModel, table=True):
    """One version of a habit's rule. A day is judged by the version with the latest
    `starts_on` on or before it; there is at most one version per habit and day."""

    __tablename__ = "habit_rule"
    __table_args__ = (
        Index("ux_habit_rule_habit_starts_on", "habit_id", "starts_on", unique=True),
        CheckConstraint(
            "(\"check\" = 'MANUAL' AND source IS NULL AND source_ref IS NULL"
            " AND threshold IS NULL AND value IS NULL)"
            " OR (\"check\" = 'DATA' AND source IS NOT NULL AND threshold IS NOT NULL"
            " AND value IS NOT NULL)",
            name="ck_habit_rule_check_fields",
        ),
        CheckConstraint(
            "(frequency = 'EVERY_DAY' AND weekdays IS NULL AND times IS NULL)"
            " OR (frequency = 'SPECIFIC_DAYS' AND weekdays IS NOT NULL AND times IS NULL)"
            " OR (frequency IN ('TIMES_A_WEEK', 'TIMES_A_MONTH') AND times IS NOT NULL"
            " AND weekdays IS NULL)",
            name="ck_habit_rule_frequency_fields",
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    habit_id: int = Field(foreign_key="habit.id", ondelete="RESTRICT", index=True)
    starts_on: date
    frequency: HabitFrequency
    weekdays: list[int] | None = Field(
        default=None, sa_column=Column(JSON(none_as_null=True), nullable=True)
    )
    times: int | None = None
    check: HabitCheck
    source: HabitSource | None = None
    source_ref: str | None = None
    threshold: HabitThreshold | None = None
    value: float | None = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class HabitMark(SQLModel, table=True):
    """An answer you gave for one day: a tick on a manual habit, "Set by you" on a data one."""

    __tablename__ = "habit_mark"
    __table_args__ = (Index("ux_habit_mark_habit_day", "habit_id", "day", unique=True),)

    id: int | None = Field(default=None, primary_key=True)
    habit_id: int = Field(foreign_key="habit.id", ondelete="RESTRICT", index=True)
    day: date
    result: HabitMarkResult
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class HabitNote(SQLModel, table=True):
    """A short note you wrote about one day of a habit. Never part of how the day is judged."""

    __tablename__ = "habit_note"
    __table_args__ = (Index("ux_habit_note_habit_day", "habit_id", "day", unique=True),)

    id: int | None = Field(default=None, primary_key=True)
    habit_id: int = Field(foreign_key="habit.id", ondelete="RESTRICT", index=True)
    day: date
    text: str
    updated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class HabitFreeze(SQLModel, table=True):
    """Days that are neither Done nor Not done, for one habit or (no `habit_id`) all habits."""

    __tablename__ = "habit_freeze"
    __table_args__ = (
        CheckConstraint("end_on >= start_on", name="ck_habit_freeze_end_after_start"),
    )

    id: int | None = Field(default=None, primary_key=True)
    habit_id: int | None = Field(
        default=None, foreign_key="habit.id", ondelete="RESTRICT", index=True
    )
    start_on: date
    end_on: date
    reason: str | None = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class ScreenCategory(SQLModel, table=True):
    __tablename__ = "screen_category"

    id: int | None = Field(default=None, primary_key=True)
    slug: str = Field(unique=True, index=True)
    name: str
    judgment: ScreenJudgment
    archived_at: datetime | None = None


class ScreenApp(SQLModel, table=True):
    __tablename__ = "screen_app"

    id: int | None = Field(default=None, primary_key=True)
    slug: str = Field(unique=True, index=True)
    name: str
    category_id: int = Field(foreign_key="screen_category.id")
    metric_id: int = Field(foreign_key="metric.id", unique=True)
    archived_at: datetime | None = None


class ScreenBudget(SQLModel, table=True):
    __tablename__ = "screen_budget"

    id: int | None = Field(default=None, primary_key=True)
    slug: str = Field(unique=True, index=True)
    name: str
    target_kind: ScreenBudgetTargetKind
    target_slug: str
    period: Period
    target_value: float
    comparator: Comparator
    active_from: date
    active_to: date | None = None


class ScreenDevice(SQLModel, table=True):
    __tablename__ = "screen_device"

    id: int | None = Field(default=None, primary_key=True)
    slug: str = Field(unique=True, index=True)
    name: str
    archived_at: datetime | None = None
    complete_through: datetime | None = None
    """UTC time this device's screen time is complete up to, written by whatever imports it."""


class ScreenSession(SQLModel, table=True):
    __tablename__ = "screen_session"
    __table_args__ = (Index("ix_screen_session_app_id_occurred_on", "app_id", "occurred_on"),)

    id: int | None = Field(default=None, primary_key=True)
    app_id: int = Field(foreign_key="screen_app.id")
    device_id: int | None = Field(default=None, foreign_key="screen_device.id")
    started_at: datetime | None = None
    ended_at: datetime | None = None
    minutes: float
    occurred_on: date
    note: str | None = None
    source: Source
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    entry_id: int | None = Field(default=None, foreign_key="entry.id", unique=True)


class LibraryTopic(SQLModel, table=True):
    __tablename__ = "library_topic"

    id: int | None = Field(default=None, primary_key=True)
    slug: str = Field(unique=True, index=True)
    name: str
    archived_at: datetime | None = None


class LibraryTitle(SQLModel, table=True):
    __tablename__ = "library_title"

    id: int | None = Field(default=None, primary_key=True)
    slug: str = Field(unique=True, index=True)
    name: str
    kind: LibraryKind
    creator: str | None = None
    recommended_by: str | None = None
    status: LibraryStatus = LibraryStatus.QUEUED
    started_on: date | None = None
    finished_on: date | None = None
    progress: str | None = None
    note: str | None = None
    rating: int | None = None
    link: str | None = None
    image_url: str | None = None
    image_bytes: bytes | None = Field(default=None, sa_column=Column(LargeBinary, nullable=True))
    image_media_type: str | None = None
    archived_at: datetime | None = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class LibraryTitleTopic(SQLModel, table=True):
    __tablename__ = "library_title_topic"

    title_id: int = Field(foreign_key="library_title.id", primary_key=True)
    topic_id: int = Field(foreign_key="library_topic.id", primary_key=True)


class SleepSession(SQLModel, table=True):
    __tablename__ = "sleep_session"

    id: int | None = Field(default=None, primary_key=True)
    started_at: datetime
    ended_at: datetime
    occurred_on: date = Field(index=True)
    note: str | None = None
    source: Source
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    device: str | None = None
    """What recorded the night, as the iPhone names it ("Apple Watch"); empty when not known."""


class SleepSessionStage(SQLModel, table=True):
    __tablename__ = "sleep_session_stage"

    id: int | None = Field(default=None, primary_key=True)
    session_id: int = Field(foreign_key="sleep_session.id", index=True)
    stage: SleepStage
    started_at: datetime
    ended_at: datetime


def _utcnow() -> datetime:
    return datetime.now(UTC)


class HealthDay(SQLModel, table=True):
    """One daily figure from Apple Health, as the phone worked it out (steps, weight, ...)."""

    __tablename__ = "health_day"
    __table_args__ = (UniqueConstraint("kind", "day", name="ux_health_day_kind_day"),)

    id: int | None = Field(default=None, primary_key=True)
    kind: HealthKind
    day: date
    value: float
    """In the kind's own unit (`HEALTH_UNITS`)."""
    updated_at: datetime = Field(default_factory=_utcnow)


class HealthWorkout(SQLModel, table=True):
    """One workout from Apple Health."""

    __tablename__ = "health_workout"
    __table_args__ = (
        UniqueConstraint("started_at", "activity", name="ux_health_workout_start_activity"),
    )

    id: int | None = Field(default=None, primary_key=True)
    activity: str
    """Apple's name for it, in words ("Running")."""
    started_at: datetime
    ended_at: datetime
    occurred_on: date = Field(index=True)
    """The local day it started."""
    energy_kcal: float | None = None
    distance_km: float | None = None
    updated_at: datetime = Field(default_factory=_utcnow)


class PhoneKey(SQLModel, table=True):
    """A secret that lets a phone add data. Only its hash is kept; never exported."""

    __tablename__ = "phone_key"

    id: int | None = Field(default=None, primary_key=True)
    name: str
    key_hash: str = Field(unique=True)
    created_at: datetime = Field(default_factory=_utcnow)
    last_used_at: datetime | None = None


class PhoneDelivery(SQLModel, table=True):
    """What one delivery brought, for Settings. The newest few are kept; never exported."""

    __tablename__ = "phone_delivery"

    id: int | None = Field(default=None, primary_key=True)
    received_at: datetime = Field(default_factory=_utcnow)
    sender: str
    counts: dict[str, int] = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))
    problems: list[str] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))


# Enum columns store member names, so CHECK constraints compare against names.
_TASK_COMPLETED = TaskStatus.COMPLETED.name


class Ambition(SQLModel, table=True):
    __tablename__ = "ambition"

    id: int | None = Field(default=None, primary_key=True)
    title: str
    description: str | None = None
    target_on: date | None = None
    weight: float | None = None
    position: int = 0
    status: QuestStatus = QuestStatus.ACTIVE
    completed_at: datetime | None = None
    archived_at: datetime | None = None
    created_at: datetime = Field(default_factory=_utcnow)
    updated_at: datetime = Field(default_factory=_utcnow)


class Goal(SQLModel, table=True):
    __tablename__ = "goal"

    id: int | None = Field(default=None, primary_key=True)
    pin_rank: int | None = None
    """Its place among the goals pinned to Home, 1 first; None when it is not pinned."""
    ambition_id: int | None = Field(
        default=None, foreign_key="ambition.id", ondelete="RESTRICT", index=True
    )
    title: str
    description: str | None = None
    success_description: str | None = None
    due_on: date | None = None
    weight: float | None = None
    position: int = 0
    status: QuestStatus = QuestStatus.ACTIVE
    completed_at: datetime | None = None
    archived_at: datetime | None = None
    created_at: datetime = Field(default_factory=_utcnow)
    updated_at: datetime = Field(default_factory=_utcnow)


class Milestone(SQLModel, table=True):
    __tablename__ = "milestone"

    id: int | None = Field(default=None, primary_key=True)
    goal_id: int = Field(foreign_key="goal.id", ondelete="RESTRICT", index=True)
    title: str
    description: str | None = None
    due_on: date | None = None
    weight: float | None = None
    position: int = 0
    status: QuestStatus = QuestStatus.ACTIVE
    completed_at: datetime | None = None
    archived_at: datetime | None = None
    created_at: datetime = Field(default_factory=_utcnow)
    updated_at: datetime = Field(default_factory=_utcnow)


class SideQuest(SQLModel, table=True):
    __tablename__ = "side_quest"

    id: int | None = Field(default=None, primary_key=True)
    title: str
    description: str | None = None
    due_on: date | None = None
    position: int = 0
    status: QuestStatus = QuestStatus.ACTIVE
    completed_at: datetime | None = None
    archived_at: datetime | None = None
    created_at: datetime = Field(default_factory=_utcnow)
    updated_at: datetime = Field(default_factory=_utcnow)


class Chapter(SQLModel, table=True):
    __tablename__ = "chapter"
    __table_args__ = (
        CheckConstraint(
            "(milestone_id IS NULL) <> (side_quest_id IS NULL)",
            name="ck_chapter_one_parent",
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    milestone_id: int | None = Field(
        default=None, foreign_key="milestone.id", ondelete="RESTRICT", index=True
    )
    side_quest_id: int | None = Field(
        default=None, foreign_key="side_quest.id", ondelete="RESTRICT", index=True
    )
    title: str
    description: str | None = None
    weight: float | None = None
    position: int = 0
    archived_at: datetime | None = None
    created_at: datetime = Field(default_factory=_utcnow)
    updated_at: datetime = Field(default_factory=_utcnow)


class Task(SQLModel, table=True):
    __tablename__ = "task"
    __table_args__ = (
        CheckConstraint(
            "(ambition_id IS NOT NULL) + (goal_id IS NOT NULL) + (milestone_id IS NOT NULL)"
            " + (chapter_id IS NOT NULL) + (side_quest_id IS NOT NULL) <= 1",
            name="ck_task_at_most_one_parent",
        ),
        CheckConstraint(
            "(ambition_id IS NULL AND goal_id IS NULL AND milestone_id IS NULL"
            " AND chapter_id IS NULL AND side_quest_id IS NULL) OR organized_at IS NOT NULL",
            name="ck_task_parent_is_organized",
        ),
        CheckConstraint(
            f"(status = '{_TASK_COMPLETED}') = (completed_at IS NOT NULL)",
            name="ck_task_completed_at",
        ),
        CheckConstraint(
            "estimate_minutes IS NULL OR estimate_minutes > 0",
            name="ck_task_estimate_positive",
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    title: str
    description: str | None = None
    status: TaskStatus = TaskStatus.TODO
    priority: TaskPriority = TaskPriority.NORMAL
    estimate_minutes: int | None = None
    due_on: date | None = None
    weight: float | None = None
    position: int = 0
    ambition_id: int | None = Field(
        default=None, foreign_key="ambition.id", ondelete="RESTRICT", index=True
    )
    goal_id: int | None = Field(
        default=None, foreign_key="goal.id", ondelete="RESTRICT", index=True
    )
    milestone_id: int | None = Field(
        default=None, foreign_key="milestone.id", ondelete="RESTRICT", index=True
    )
    chapter_id: int | None = Field(
        default=None, foreign_key="chapter.id", ondelete="RESTRICT", index=True
    )
    side_quest_id: int | None = Field(
        default=None, foreign_key="side_quest.id", ondelete="RESTRICT", index=True
    )
    organized_at: datetime | None = Field(default=None, index=True)
    started_at: datetime | None = None
    completed_at: datetime | None = None
    archived_at: datetime | None = None
    created_at: datetime = Field(default_factory=_utcnow)
    updated_at: datetime = Field(default_factory=_utcnow)


class HabitSupport(SQLModel, table=True):
    """A habit supports one quest item, at any level. Informational only: no quest rule reads it.

    Exactly one of the item columns is set, so every link has a real foreign key.
    """

    __tablename__ = "habit_support"
    __table_args__ = (
        CheckConstraint(
            "(ambition_id IS NOT NULL) + (goal_id IS NOT NULL) + (milestone_id IS NOT NULL)"
            " + (side_quest_id IS NOT NULL) + (chapter_id IS NOT NULL) + (task_id IS NOT NULL)"
            " = 1",
            name="ck_habit_support_one_item",
        ),
        *(
            Index(
                f"ux_habit_support_{column}",
                "habit_id",
                column,
                unique=True,
                sqlite_where=text(f"{column} IS NOT NULL"),
            )
            for column in (
                "ambition_id",
                "goal_id",
                "milestone_id",
                "side_quest_id",
                "chapter_id",
                "task_id",
            )
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    habit_id: int = Field(foreign_key="habit.id", ondelete="RESTRICT", index=True)
    ambition_id: int | None = Field(
        default=None, foreign_key="ambition.id", ondelete="RESTRICT", index=True
    )
    goal_id: int | None = Field(
        default=None, foreign_key="goal.id", ondelete="RESTRICT", index=True
    )
    milestone_id: int | None = Field(
        default=None, foreign_key="milestone.id", ondelete="RESTRICT", index=True
    )
    side_quest_id: int | None = Field(
        default=None, foreign_key="side_quest.id", ondelete="RESTRICT", index=True
    )
    chapter_id: int | None = Field(
        default=None, foreign_key="chapter.id", ondelete="RESTRICT", index=True
    )
    task_id: int | None = Field(
        default=None, foreign_key="task.id", ondelete="RESTRICT", index=True
    )
    created_at: datetime = Field(default_factory=_utcnow)


class TimeBlock(SQLModel, table=True):
    __tablename__ = "time_block"
    __table_args__ = (
        CheckConstraint("end_at > start_at", name="ck_time_block_end_after_start"),
        Index(
            "ux_time_block_provider_external_event",
            "provider",
            "external_event_id",
            unique=True,
            sqlite_where=text("external_event_id IS NOT NULL"),
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    task_id: int = Field(foreign_key="task.id", ondelete="RESTRICT", index=True)
    start_at: datetime = Field(index=True)
    end_at: datetime
    status: TimeBlockStatus = TimeBlockStatus.SCHEDULED
    provider: TimeBlockProvider = TimeBlockProvider.INTERNAL
    external_event_id: str | None = None
    created_at: datetime = Field(default_factory=_utcnow)
    updated_at: datetime = Field(default_factory=_utcnow)


class Challenge(SQLModel, table=True):
    """One challenge you take part in, for a fixed window of days.

    Joined from the catalog (`template` names the catalog entry) or made by you (`template`
    empty). Joining copies the entry's title, tiers, habits, and totals here, so a later change to
    the catalog never changes a challenge already under way. Progress, tier, and state are
    computed on read.
    """

    __tablename__ = "challenge"
    __table_args__ = (CheckConstraint("ends_on >= starts_on", name="ck_challenge_end_after_start"),)

    id: int | None = Field(default=None, primary_key=True)
    template: str | None = Field(default=None, index=True)
    title: str
    description: str | None = None
    badge: str
    """The emblem shown for the challenge, in the colour of the tier earned."""
    difficulty: ChallengeDifficulty = ChallengeDifficulty.NORMAL
    tiers: list[int] = Field(sa_column=Column(JSON, nullable=False))
    """Thresholds in percent, ascending; the first is Bronze, then Silver, Gold, and so on."""
    reward: str | None = None
    starts_on: date
    ends_on: date
    abandoned_at: datetime | None = None
    settled_at: datetime | None = None
    """When the habits made for the challenge were archived, after it ended or was abandoned."""
    created_at: datetime = Field(default_factory=_utcnow)
    updated_at: datetime = Field(default_factory=_utcnow)


class ChallengeHabit(SQLModel, table=True):
    """A habit a challenge counts. Its ticks are the habit's own: nothing is logged twice."""

    __tablename__ = "challenge_habit"
    __table_args__ = (Index("ux_challenge_habit", "challenge_id", "habit_id", unique=True),)

    id: int | None = Field(default=None, primary_key=True)
    challenge_id: int = Field(foreign_key="challenge.id", ondelete="RESTRICT", index=True)
    habit_id: int = Field(foreign_key="habit.id", ondelete="RESTRICT", index=True)
    made_for_challenge: bool = False
    """Created when you joined; archived when the challenge ends."""
    position: int = 0
    created_at: datetime = Field(default_factory=_utcnow)


class ChallengeTotal(SQLModel, table=True):
    """A running total a challenge counts: session time, or the sum of one metric's entries.

    A session total names at most one quest item (none counts every session); a metric total
    names its metric.
    """

    __tablename__ = "challenge_total"
    __table_args__ = (
        CheckConstraint("target > 0", name="ck_challenge_total_target"),
        CheckConstraint(
            "(kind = 'METRIC_SUM' AND metric_id IS NOT NULL AND ambition_id IS NULL"
            " AND goal_id IS NULL AND milestone_id IS NULL AND side_quest_id IS NULL"
            " AND chapter_id IS NULL AND task_id IS NULL)"
            " OR (kind = 'SESSION_MINUTES' AND metric_id IS NULL"
            " AND (ambition_id IS NOT NULL) + (goal_id IS NOT NULL) + (milestone_id IS NOT NULL)"
            " + (side_quest_id IS NOT NULL) + (chapter_id IS NOT NULL) + (task_id IS NOT NULL)"
            " <= 1)",
            name="ck_challenge_total_fields",
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    challenge_id: int = Field(foreign_key="challenge.id", ondelete="RESTRICT", index=True)
    kind: ChallengeTotalKind
    label: str
    target: float
    """Minutes for session time; the metric's own unit otherwise."""
    metric_id: int | None = Field(
        default=None, foreign_key="metric.id", ondelete="RESTRICT", index=True
    )
    ambition_id: int | None = Field(
        default=None, foreign_key="ambition.id", ondelete="RESTRICT", index=True
    )
    goal_id: int | None = Field(
        default=None, foreign_key="goal.id", ondelete="RESTRICT", index=True
    )
    milestone_id: int | None = Field(
        default=None, foreign_key="milestone.id", ondelete="RESTRICT", index=True
    )
    side_quest_id: int | None = Field(
        default=None, foreign_key="side_quest.id", ondelete="RESTRICT", index=True
    )
    chapter_id: int | None = Field(
        default=None, foreign_key="chapter.id", ondelete="RESTRICT", index=True
    )
    task_id: int | None = Field(
        default=None, foreign_key="task.id", ondelete="RESTRICT", index=True
    )
    position: int = 0
    created_at: datetime = Field(default_factory=_utcnow)


class GoogleAccount(SQLModel, table=True):
    """A Google account connected for Calendar. Its tokens are secrets: the API never
    returns them and export leaves this table out."""

    __tablename__ = "google_account"

    id: int | None = Field(default=None, primary_key=True)
    email: str = Field(unique=True)
    refresh_token: str
    access_token: str | None = None
    access_expires_at: datetime | None = None
    created_at: datetime = Field(default_factory=_utcnow)
    updated_at: datetime = Field(default_factory=_utcnow)


class CalendarSource(SQLModel, table=True):
    """One calendar of a connected account, as Google lists it. `visible` is Atlas's own toggle
    for the Plan; it starts as the calendar's "selected" flag in Google Calendar."""

    __tablename__ = "calendar_source"
    __table_args__ = (
        UniqueConstraint("account_id", "external_id", name="ux_calendar_source_external"),
    )

    id: int | None = Field(default=None, primary_key=True)
    account_id: int = Field(foreign_key="google_account.id", ondelete="CASCADE", index=True)
    external_id: str
    name: str
    color: str
    primary: bool = False
    visible: bool = True
    position: int = 0
    created_at: datetime = Field(default_factory=_utcnow)
    updated_at: datetime = Field(default_factory=_utcnow)


class CalendarPush(SQLModel, table=True):
    """Sending sessions to a Google calendar Atlas made for itself, for one account. Kept when
    the account is disconnected, so reconnecting the same one goes on with the same calendar."""

    __tablename__ = "calendar_push"

    id: int | None = Field(default=None, primary_key=True)
    email: str = Field(unique=True)
    allowed: bool = False
    enabled: bool = False
    calendar_id: str | None = None
    sent_at: datetime | None = None
    error: str | None = None
    created_at: datetime = Field(default_factory=_utcnow)
    updated_at: datetime = Field(default_factory=_utcnow)


class CalendarPushEvent(SQLModel, table=True):
    """The Google event of one session. `block_id` is not a foreign key: the row outlives a
    deleted session until its event is removed from Google too."""

    __tablename__ = "calendar_push_event"

    block_id: int = Field(primary_key=True)
    event_id: str = Field(unique=True)
    fingerprint: str = ""
    """What Google was last sent (`SentSession.fingerprint`); empty when it must be sent again."""


class Capture(SQLModel, table=True):
    """Something you said or typed into the Inbox, as it came in. Its proposed items are in
    `capture_item`; whether it still needs you is computed from them."""

    __tablename__ = "capture"

    id: int | None = Field(default=None, primary_key=True)
    source: CaptureSource = CaptureSource.TEXT
    status: CaptureStatus = CaptureStatus.PARSING
    transcript_raw: str
    transcript_clean: str | None = None
    language: str | None = None
    parser: str | None = None
    """What split it into items: `rules`, or the local model's name."""
    error: str | None = None
    audio_bytes: bytes | None = Field(default=None, sa_column=Column(LargeBinary, nullable=True))
    """A voice capture's recording, kept only until it is turned into text (16 kHz mono WAV)."""
    audio_type: str | None = None
    audio_seconds: float | None = None
    occurred_on: date
    created_at: datetime = Field(default_factory=_utcnow)
    updated_at: datetime = Field(default_factory=_utcnow)


class CaptureItem(SQLModel, table=True):
    """One item a capture proposed, and what you decided about it. The fields hold the latest
    version (yours once you edit it); `corrections` lists which fields you changed."""

    __tablename__ = "capture_item"
    __table_args__ = (
        CheckConstraint(
            "(place_kind IS NULL) = (place_key IS NULL)", name="ck_capture_item_place_pair"
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    capture_id: int = Field(foreign_key="capture.id", ondelete="RESTRICT", index=True)
    position: int = 0
    kind: ItemKind
    state: ItemState = ItemState.PROPOSED
    title: str
    body: str | None = None
    span: str | None = None
    """The words of the transcript this item came from."""
    when_words: str | None = None
    due_on: date | None = None
    start_time: time | None = None
    end_time: time | None = None
    priority: TaskPriority | None = None
    target: str | None = None
    """What the item acts on: a habit or metric slug, or a task id."""
    value: float | None = None
    place_kind: PlaceKind | None = None
    place_key: str | None = None
    candidates: list[dict[str, object]] | None = Field(
        default=None, sa_column=Column(JSON(none_as_null=True), nullable=True)
    )
    corrections: list[str] | None = Field(
        default=None, sa_column=Column(JSON(none_as_null=True), nullable=True)
    )
    result_kind: str | None = None
    result_id: int | None = None
    decided_at: datetime | None = None
    created_at: datetime = Field(default_factory=_utcnow)


class Note(SQLModel, table=True):
    """A thought you kept. It hangs on at most one item; with none it is an unlinked note."""

    __tablename__ = "note"
    __table_args__ = (
        CheckConstraint(
            "(ambition_id IS NOT NULL) + (goal_id IS NOT NULL) + (milestone_id IS NOT NULL)"
            " + (chapter_id IS NOT NULL) + (side_quest_id IS NOT NULL) + (task_id IS NOT NULL)"
            " + (habit_id IS NOT NULL) <= 1",
            name="ck_note_at_most_one_link",
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    text: str
    occurred_on: date = Field(index=True)
    ambition_id: int | None = Field(
        default=None, foreign_key="ambition.id", ondelete="RESTRICT", index=True
    )
    goal_id: int | None = Field(
        default=None, foreign_key="goal.id", ondelete="RESTRICT", index=True
    )
    milestone_id: int | None = Field(
        default=None, foreign_key="milestone.id", ondelete="RESTRICT", index=True
    )
    chapter_id: int | None = Field(
        default=None, foreign_key="chapter.id", ondelete="RESTRICT", index=True
    )
    side_quest_id: int | None = Field(
        default=None, foreign_key="side_quest.id", ondelete="RESTRICT", index=True
    )
    task_id: int | None = Field(
        default=None, foreign_key="task.id", ondelete="RESTRICT", index=True
    )
    habit_id: int | None = Field(
        default=None, foreign_key="habit.id", ondelete="RESTRICT", index=True
    )
    capture_item_id: int | None = Field(
        default=None, foreign_key="capture_item.id", ondelete="RESTRICT", index=True
    )
    created_at: datetime = Field(default_factory=_utcnow)
    updated_at: datetime = Field(default_factory=_utcnow)


class SchemaVersion(SQLModel, table=True):
    __tablename__ = "schema_version"

    id: int = Field(default=1, primary_key=True)
    version: int
