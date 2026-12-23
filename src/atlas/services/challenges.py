"""Challenges: join one from the catalog or make your own, then follow it to its tier.

Stored: the challenge (its window, tiers, badge, difficulty, reward), the habits it counts, and
its running totals. Everything else (each part's progress, completion, pace, tier, state) is
computed on read from the habits' own results, entries, and sessions.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from sqlmodel import Session, col, select

from atlas.db.models import (
    Challenge,
    ChallengeHabit,
    ChallengeTotal,
    Entry,
    Habit,
    Metric,
    TimeBlock,
)
from atlas.domain import (
    Aggregation,
    ChallengeDifficulty,
    ChallengeState,
    ChallengeTier,
    ChallengeTotalKind,
    Direction,
    TimeBlockStatus,
    TimeOfDay,
    ValueType,
)
from atlas.domain.challenge_catalog import (
    ATLAS_AUTHOR,
    CATALOG,
    CatalogChallenge,
    CatalogHabit,
    CatalogMetric,
    catalog_entry,
)
from atlas.domain.challenges import (
    BADGES,
    TIERS,
    Part,
    challenge_state,
    check_tiers,
    check_window,
    completion,
    day_number,
    days_left,
    expected_completion,
    next_tier,
    pace,
    tier_reached,
    total_part,
    window_days,
)
from atlas.domain.habits import Pace
from atlas.domain.instants import interval_minutes, naive_day_range
from atlas.domain.quests import QuestKind
from atlas.services.clock import resolve_today
from atlas.services.errors import ConflictError, NotFoundError, ValidationError
from atlas.services.habit_results import habit_results
from atlas.services.habit_views import habit_clock
from atlas.services.habits import RuleInput, create_habit, validate_rule
from atlas.services.lookups import require_habit
from atlas.services.metrics import create_metric
from atlas.services.quests import SUPPORT_COLUMNS, ItemRef, QuestIndex
from atlas.services.slugs import normalize_slug, slug_from_name
from atlas.settings import load_settings

SUMMABLE = (ValueType.BOOL, ValueType.COUNT, ValueType.QUANTITY, ValueType.DURATION)
ItemKey = tuple[QuestKind, int]


@dataclass(frozen=True, slots=True)
class NewHabit:
    """A habit made for your own challenge; it is archived when the challenge ends."""

    name: str
    rule: RuleInput
    time_of_day: TimeOfDay = TimeOfDay.ANYTIME


@dataclass(frozen=True, slots=True)
class TotalInput:
    kind: ChallengeTotalKind
    label: str
    target: float
    metric: str | None = None
    """The metric's slug, for a metric total."""
    item: ItemKey | None = None
    """The quest item whose sessions count, for session time; none counts every session."""


@dataclass(frozen=True, slots=True)
class TierView:
    tier: ChallengeTier
    threshold: int


@dataclass(frozen=True, slots=True)
class ChallengeHabitView:
    slug: str
    name: str
    archived: bool
    made_for_challenge: bool
    done: float
    target: float
    expected: float
    completion: float | None


@dataclass(frozen=True, slots=True)
class ChallengeTotalView:
    id: int
    kind: ChallengeTotalKind
    label: str
    value: float
    target: float
    expected: float
    completion: float | None
    unit: str | None
    """`min` for session time, else the metric's unit."""
    metric: str | None
    item: ItemRef | None


@dataclass(frozen=True, slots=True)
class ChallengeView:
    id: int
    template: str | None
    author: str | None
    """Who set the challenge: the catalog's author, or none for your own."""
    title: str
    description: str | None
    badge: str
    difficulty: ChallengeDifficulty
    tiers: list[TierView]
    reward: str | None
    starts_on: date
    ends_on: date
    days: int
    day: int
    """Which day of the challenge the As of date is (0 before it starts)."""
    days_left: int
    state: ChallengeState
    completion: float | None
    expected: float | None
    pace: Pace | None
    tier: ChallengeTier | None
    """Finished: the tier earned. Running: the highest tier reached so far."""
    next_tier: TierView | None
    habits: list[ChallengeHabitView]
    totals: list[ChallengeTotalView]
    locked: bool
    """Started: only the title, description, and reward can change."""
    abandoned_at: datetime | None
    created_at: datetime


@dataclass(frozen=True, slots=True)
class CatalogEntryView:
    entry: CatalogChallenge
    joined: int | None
    """Your upcoming or running challenge from this entry, if there is one."""


@dataclass(frozen=True, slots=True)
class ChallengesView:
    as_of: date
    challenges: list[ChallengeView]
    """Running and waiting first, then upcoming, then finished and abandoned, newest first."""


# --- Catalog --------------------------------------------------------------------------------


def challenge_catalog(session: Session, *, as_of: date | None = None) -> list[CatalogEntryView]:
    today = resolve_today(as_of)
    open_rows = session.exec(
        select(Challenge).where(
            col(Challenge.template).is_not(None),
            col(Challenge.abandoned_at).is_(None),
            Challenge.ends_on >= today,
        )
    ).all()
    joined = {row.template: row.id for row in open_rows}
    return [CatalogEntryView(entry, joined.get(entry.key)) for entry in CATALOG]


def join_challenge(
    session: Session,
    key: str,
    *,
    starts_on: date | None = None,
    reward: str | None = None,
    use_habits: Mapping[str, str] | None = None,
    session_items: Mapping[str, ItemKey] | None = None,
) -> Challenge:
    """Join a catalog challenge from `starts_on` (today by default) for its number of days.

    Each of its habits is created for you (first day = the start) unless `use_habits` maps the
    habit's key to one of your active habits, which then counts instead. A metric total uses
    your metric with the entry's slug, or creates it. `session_items` narrows a session total
    to one quest item's sessions.
    """
    entry = catalog_entry(key)
    if entry is None:
        raise NotFoundError("challenge template", key)
    start = resolve_today(None) if starts_on is None else starts_on
    use_habits = dict(use_habits or {})
    session_items = dict(session_items or {})
    habit_keys = {habit.key for habit in entry.habits}
    total_keys = {total.key for total in entry.totals}
    for name in use_habits:
        if name not in habit_keys:
            raise ValidationError(f"challenge {key!r} has no habit {name!r}")
    for name in session_items:
        if name not in total_keys:
            raise ValidationError(f"challenge {key!r} has no total {name!r}")
    existing = {name: _active_habit(session, slug) for name, slug in use_habits.items()}
    rules = {
        habit.key: validate_rule(session, _catalog_rule(habit))
        for habit in entry.habits
        if habit.key not in existing
    }
    index = QuestIndex(session) if session_items else None
    for item in session_items.values():
        _check_item(index, item)
    for total in entry.totals:
        if total.metric is not None:
            _check_metric_slug(session, total.metric.slug)

    challenge = Challenge(
        template=entry.key,
        title=entry.title,
        description=entry.description,
        badge=entry.badge,
        difficulty=entry.difficulty,
        tiers=list(entry.tiers),
        reward=_text(reward),
        starts_on=start,
        ends_on=start + timedelta(days=entry.days - 1),
    )
    links: list[tuple[Habit, bool]] = []
    for habit in entry.habits:
        if habit.key in existing:
            links.append((existing[habit.key], False))
        else:
            made = create_habit(
                session,
                habit.name,
                rules[habit.key],
                slug=_free_slug(session, habit.name),
                time_of_day=habit.time_of_day,
                first_day=start,
            )
            links.append((made, True))
    totals: list[ChallengeTotal] = []
    for position, total in enumerate(entry.totals):
        metric_id = None
        if total.metric is not None:
            metric_id = _metric_for(session, total.metric.slug, total.metric).id
        totals.append(
            _total_row(
                total.kind,
                total.label,
                total.target,
                metric_id,
                session_items.get(total.key),
                position,
            )
        )
    return _save(session, challenge, links, totals)


# --- Your own challenges --------------------------------------------------------------------


def create_challenge(
    session: Session,
    *,
    title: str,
    starts_on: date,
    ends_on: date,
    tiers: Sequence[int],
    badge: str = "star",
    difficulty: ChallengeDifficulty = ChallengeDifficulty.NORMAL,
    description: str | None = None,
    reward: str | None = None,
    habits: Sequence[str] = (),
    new_habits: Sequence[NewHabit] = (),
    totals: Sequence[TotalInput] = (),
) -> Challenge:
    """Make your own challenge: you set its window, tiers, habits, and totals. It needs at least
    one habit or total."""
    title = _required_text(title, "a challenge needs a title")
    _check_window(starts_on, ends_on)
    thresholds = _check_tiers(tiers)
    _check_badge(badge)
    if not habits and not new_habits and not totals:
        raise ValidationError("a challenge needs at least one habit or running total")
    if len(set(habits)) != len(habits):
        raise ValidationError("a habit is counted once per challenge")
    existing = [_active_habit(session, slug) for slug in habits]
    for habit in new_habits:
        _required_text(habit.name, "a habit needs a name")
    rules = [validate_rule(session, habit.rule) for habit in new_habits]
    index = QuestIndex(session) if any(total.item is not None for total in totals) else None
    metrics: list[int | None] = []
    for total in totals:
        metrics.append(_check_total(session, index, total))

    challenge = Challenge(
        title=title,
        description=_text(description),
        badge=badge,
        difficulty=ChallengeDifficulty(difficulty),
        tiers=list(thresholds),
        reward=_text(reward),
        starts_on=starts_on,
        ends_on=ends_on,
    )
    links: list[tuple[Habit, bool]] = [(habit, False) for habit in existing]
    for habit, rule in zip(new_habits, rules, strict=True):
        made = create_habit(
            session,
            habit.name,
            rule,
            slug=_free_slug(session, habit.name),
            time_of_day=habit.time_of_day,
            first_day=starts_on,
        )
        links.append((made, True))
    rows = [
        _total_row(total.kind, total.label, total.target, metric_id, total.item, position)
        for position, (total, metric_id) in enumerate(zip(totals, metrics, strict=True))
    ]
    return _save(session, challenge, links, rows)


def update_challenge(
    session: Session,
    challenge_id: int,
    *,
    fields: Mapping[str, object],
    today: date | None = None,
) -> Challenge:
    """Change a challenge. Once it has started only `title`, `description`, and `reward` can
    change. A joined challenge's tiers, badge, and difficulty are its author's and never change;
    its dates can move before it starts, keeping its length."""
    row = _require(session, challenge_id)
    today = resolve_today(today)
    free = {"title", "description", "reward"}
    planned = {"starts_on", "ends_on", "tiers", "badge", "difficulty"}
    unknown = set(fields) - free - planned
    if unknown:
        raise ValidationError(f"unknown field(s): {', '.join(sorted(unknown))}")
    locked = set(fields) & planned
    if locked and (row.starts_on <= today or row.abandoned_at is not None):
        raise ConflictError(
            "this challenge has started; only its title, description, and reward can change"
        )
    if row.template is not None and locked & {"tiers", "badge", "difficulty", "ends_on"}:
        raise ConflictError(
            "a challenge from the catalog keeps its author's tiers, badge, difficulty, and "
            "length; change its start instead"
        )
    if "title" in fields:
        row.title = _required_text(fields["title"], "a challenge needs a title")
    if "description" in fields:
        row.description = _text(fields["description"])
    if "reward" in fields:
        row.reward = _text(fields["reward"])
    if "starts_on" in fields:
        start = fields["starts_on"]
        if not isinstance(start, date):
            raise ValidationError("starts_on is a date")
        if row.template is not None:
            row.ends_on = start + (row.ends_on - row.starts_on)
        row.starts_on = start
        _move_made_habits(session, row)
    if "ends_on" in fields:
        end = fields["ends_on"]
        if not isinstance(end, date):
            raise ValidationError("ends_on is a date")
        row.ends_on = end
    _check_window(row.starts_on, row.ends_on)
    if "tiers" in fields:
        tiers = fields["tiers"]
        if not isinstance(tiers, Sequence):
            raise ValidationError("tiers is a list of percentages")
        row.tiers = list(_check_tiers(tiers))
    if "badge" in fields:
        badge = fields["badge"]
        _check_badge(badge)
        row.badge = str(badge)
    if "difficulty" in fields:
        row.difficulty = ChallengeDifficulty(str(fields["difficulty"]))
    row.updated_at = datetime.now(UTC)
    session.add(row)
    session.commit()
    session.refresh(row)
    return row


def abandon_challenge(
    session: Session, challenge_id: int, *, today: date | None = None
) -> Challenge:
    """Give up a running challenge: it reads Abandoned, not a tier, and its habits made for it
    are archived."""
    row = _require(session, challenge_id)
    today = resolve_today(today)
    if row.abandoned_at is not None:
        raise ConflictError("this challenge is already abandoned")
    if row.starts_on > today:
        raise ConflictError("this challenge has not started; delete it instead")
    if row.ends_on < today:
        raise ConflictError("this challenge is over")
    row.abandoned_at = datetime.now(UTC)
    row.updated_at = row.abandoned_at
    session.add(row)
    session.commit()
    settle_challenges(session, today=today)
    session.refresh(row)
    return row


def delete_challenge(session: Session, challenge_id: int) -> None:
    """Delete a challenge with its links and totals. Its habits stay, with their history."""
    row = _require(session, challenge_id)
    for model in (ChallengeHabit, ChallengeTotal):
        for link in session.exec(select(model).where(model.challenge_id == row.id)).all():
            session.delete(link)
    session.flush()
    session.delete(row)
    session.commit()


def settle_challenges(session: Session, *, today: date | None = None) -> int:
    """Archive the habits made for challenges that ended or were abandoned, once per challenge
    (`settled_at`), so a habit you restore afterwards stays. A habit another open challenge
    still counts is left alone. Returns how many habits were archived."""
    today = resolve_today(today)
    rows = session.exec(select(Challenge).where(col(Challenge.settled_at).is_(None))).all()
    due = [row for row in rows if row.abandoned_at is not None or row.ends_on < today]
    if not due:
        return 0
    open_ids = {
        row.id
        for row in session.exec(
            select(Challenge).where(
                col(Challenge.abandoned_at).is_(None), Challenge.ends_on >= today
            )
        ).all()
    }
    now = datetime.now(UTC)
    archived = 0
    for row in due:
        for link in _links(session, row):
            if not link.made_for_challenge:
                continue
            habit = session.get(Habit, link.habit_id)
            if habit is None or habit.archived_at is not None:
                continue
            others = session.exec(
                select(ChallengeHabit).where(
                    ChallengeHabit.habit_id == habit.id, ChallengeHabit.challenge_id != row.id
                )
            ).all()
            if any(other.challenge_id in open_ids for other in others):
                continue
            habit.archived_at = now
            session.add(habit)
            archived += 1
        row.settled_at = now
        session.add(row)
    session.commit()
    return archived


# --- Reading --------------------------------------------------------------------------------


def challenges_view(
    session: Session, *, as_of: date | None = None, now: datetime | None = None
) -> ChallengesView:
    clock = habit_clock(as_of, now)
    rows = session.exec(select(Challenge)).all()
    views = [_view(session, row, as_of, now) for row in rows]
    order = {
        ChallengeState.RUNNING: 0,
        ChallengeState.WAITING: 1,
        ChallengeState.UPCOMING: 2,
        ChallengeState.FINISHED: 3,
        ChallengeState.ABANDONED: 3,
    }
    views.sort(
        key=lambda view: (
            order[view.state],
            view.starts_on.toordinal()
            if view.state is ChallengeState.UPCOMING
            else -view.ends_on.toordinal(),
            view.id,
        )
    )
    return ChallengesView(clock.today, views)


def get_challenge(
    session: Session,
    challenge_id: int,
    *,
    as_of: date | None = None,
    now: datetime | None = None,
) -> ChallengeView:
    return _view(session, _require(session, challenge_id), as_of, now)


def _view(
    session: Session, row: Challenge, as_of: date | None, now: datetime | None
) -> ChallengeView:
    clock = habit_clock(as_of, now)
    today = clock.today
    links = _links(session, row)
    habits = [session.get(Habit, link.habit_id) for link in links]
    results = {
        item.habit.id: item
        for item in habit_results(
            session,
            [habit for habit in habits if habit is not None],
            row.ends_on,
            clock,
            since=row.starts_on,
        )
    }
    habit_views: list[ChallengeHabitView] = []
    parts: list[Part] = []
    waiting = False
    for link, habit in zip(links, habits, strict=True):
        if habit is None:
            continue
        counted = results[habit.id].challenge_part(row.starts_on, row.ends_on)
        waiting = waiting or counted.waiting
        part = counted.part
        parts.append(part)
        habit_views.append(
            ChallengeHabitView(
                slug=habit.slug,
                name=habit.name,
                archived=habit.archived_at is not None,
                made_for_challenge=link.made_for_challenge,
                done=part.done,
                target=part.target,
                expected=part.expected,
                completion=part.completion,
            )
        )
    total_views = [
        _total_view(session, total, row, today, parts) for total in _totals(session, row)
    ]
    share = completion(parts)
    expected = expected_completion(parts)
    reached = tier_reached(share, row.tiers)
    following = next_tier(share, row.tiers)
    state = challenge_state(
        row.starts_on,
        row.ends_on,
        today,
        abandoned=row.abandoned_at is not None,
        waiting=waiting,
    )
    running = state is ChallengeState.RUNNING
    return ChallengeView(
        id=row.id or 0,
        template=row.template,
        author=ATLAS_AUTHOR if row.template is not None else None,
        title=row.title,
        description=row.description,
        badge=row.badge,
        difficulty=ChallengeDifficulty(row.difficulty),
        tiers=[TierView(TIERS[index], value) for index, value in enumerate(row.tiers)],
        reward=row.reward,
        starts_on=row.starts_on,
        ends_on=row.ends_on,
        days=window_days(row.starts_on, row.ends_on),
        day=day_number(row.starts_on, row.ends_on, today),
        days_left=days_left(row.ends_on, today) if today >= row.starts_on else 0,
        state=state,
        completion=share,
        expected=expected if running else None,
        pace=pace(share, expected) if running else None,
        tier=None if reached is None or state is ChallengeState.ABANDONED else TIERS[reached],
        next_tier=(
            TierView(TIERS[following], row.tiers[following])
            if following is not None and state in (ChallengeState.RUNNING, ChallengeState.UPCOMING)
            else None
        ),
        habits=habit_views,
        totals=total_views,
        locked=row.starts_on <= resolve_today(None) or row.abandoned_at is not None,
        abandoned_at=row.abandoned_at,
        created_at=row.created_at,
    )


def _total_view(
    session: Session, total: ChallengeTotal, row: Challenge, today: date, parts: list[Part]
) -> ChallengeTotalView:
    last = min(row.ends_on, today)
    item = _total_item(total)
    unit: str | None
    metric_slug: str | None = None
    if ChallengeTotalKind(total.kind) is ChallengeTotalKind.METRIC_SUM:
        metric = session.get(Metric, total.metric_id)
        unit = metric.unit if metric is not None else None
        metric_slug = metric.slug if metric is not None else None
        value = _metric_sum(session, total.metric_id, row.starts_on, last)
    else:
        unit = "min"
        value = _session_minutes(session, item, row.starts_on, last)
    part = total_part(value, total.target, row.starts_on, row.ends_on, today)
    parts.append(part)
    ref = None
    if item is not None:
        ref = QuestIndex(session).ref(*item)
    return ChallengeTotalView(
        id=total.id or 0,
        kind=ChallengeTotalKind(total.kind),
        label=total.label,
        value=value,
        target=total.target,
        expected=part.expected,
        completion=part.completion,
        unit=unit,
        metric=metric_slug,
        item=ref,
    )


def _metric_sum(session: Session, metric_id: int | None, start: date, last: date) -> float:
    if metric_id is None or last < start:
        return 0.0
    entries = session.exec(
        select(Entry).where(
            Entry.metric_id == metric_id, Entry.occurred_on >= start, Entry.occurred_on <= last
        )
    ).all()
    total = 0.0
    for entry in entries:
        if entry.value_num is not None:
            total += entry.value_num
        elif entry.value_bool:
            total += 1
    return total


def _session_minutes(session: Session, item: ItemKey | None, start: date, last: date) -> float:
    """Minutes of sessions marked done whose local start day is in the window, on tasks at or
    under `item` (every session without one)."""
    if last < start:
        return 0.0
    timezone = load_settings().timezone
    first, end = naive_day_range(start, last, timezone)
    statement = select(TimeBlock).where(
        TimeBlock.status == TimeBlockStatus.COMPLETED,
        col(TimeBlock.start_at) >= first,
        col(TimeBlock.start_at) < end,
    )
    if item is not None:
        statement = statement.where(col(TimeBlock.task_id).in_(_tasks_under(session, item)))
    return sum(
        interval_minutes(block.start_at, block.end_at) for block in session.exec(statement).all()
    )


def _tasks_under(session: Session, item: ItemKey) -> list[int]:
    index = QuestIndex(session)
    found: list[int] = [item[1]] if item[0] is QuestKind.TASK else []
    stack = [item]
    while stack:
        for child in index.child_keys(*stack.pop()):
            if child[0] is QuestKind.TASK:
                found.append(child[1])
            stack.append(child)
    return found


# --- Helpers --------------------------------------------------------------------------------


def _save(
    session: Session,
    challenge: Challenge,
    links: list[tuple[Habit, bool]],
    totals: list[ChallengeTotal],
) -> Challenge:
    session.add(challenge)
    session.flush()
    for position, (habit, made) in enumerate(links):
        session.add(
            ChallengeHabit(
                challenge_id=challenge.id,
                habit_id=habit.id,
                made_for_challenge=made,
                position=position,
            )
        )
    for total in totals:
        total.challenge_id = challenge.id or 0
        session.add(total)
    session.commit()
    session.refresh(challenge)
    return challenge


def _total_row(
    kind: ChallengeTotalKind,
    label: str,
    target: float,
    metric_id: int | None,
    item: ItemKey | None,
    position: int,
) -> ChallengeTotal:
    row = ChallengeTotal(
        challenge_id=0,
        kind=ChallengeTotalKind(kind),
        label=label,
        target=target,
        metric_id=metric_id,
        position=position,
    )
    if item is not None:
        setattr(row, SUPPORT_COLUMNS[item[0]], item[1])
    return row


def _total_item(total: ChallengeTotal) -> ItemKey | None:
    for kind, column in SUPPORT_COLUMNS.items():
        value = getattr(total, column)
        if value is not None:
            return kind, value
    return None


def _links(session: Session, row: Challenge) -> list[ChallengeHabit]:
    return list(
        session.exec(
            select(ChallengeHabit)
            .where(ChallengeHabit.challenge_id == row.id)
            .order_by(ChallengeHabit.position, ChallengeHabit.id)
        ).all()
    )


def _totals(session: Session, row: Challenge) -> list[ChallengeTotal]:
    return list(
        session.exec(
            select(ChallengeTotal)
            .where(ChallengeTotal.challenge_id == row.id)
            .order_by(ChallengeTotal.position, ChallengeTotal.id)
        ).all()
    )


def _move_made_habits(session: Session, row: Challenge) -> None:
    """Habits made for a challenge start with it; moving the start moves their first day."""
    for link in _links(session, row):
        if link.made_for_challenge:
            habit = session.get(Habit, link.habit_id)
            if habit is not None:
                habit.first_day = row.starts_on
                session.add(habit)


def _require(session: Session, challenge_id: int) -> Challenge:
    row = session.get(Challenge, challenge_id)
    if row is None:
        raise NotFoundError("challenge", challenge_id)
    return row


def _active_habit(session: Session, slug: str) -> Habit:
    habit = require_habit(session, normalize_slug(slug))
    if habit.archived_at is not None:
        raise ValidationError(f"habit {habit.slug!r} is archived; restore it first")
    return habit


def _free_slug(session: Session, name: str) -> str:
    base = slug_from_name(name)
    slug = base
    number = 2
    while session.exec(select(Habit).where(Habit.slug == slug)).first() is not None:
        slug = f"{base}-{number}"
        number += 1
    return slug


def _catalog_rule(habit: CatalogHabit) -> RuleInput:
    return RuleInput(
        frequency=habit.frequency,
        check=habit.check,
        weekdays=habit.weekdays,
        times=habit.times,
        source=habit.source,
        threshold=habit.threshold,
        value=habit.value,
    )


def _check_total(session: Session, index: QuestIndex | None, total: TotalInput) -> int | None:
    _required_text(total.label, "a running total needs a label")
    if not total.target > 0:
        raise ValidationError("a running total's target is above 0")
    if ChallengeTotalKind(total.kind) is ChallengeTotalKind.METRIC_SUM:
        if total.metric is None or total.item is not None:
            raise ValidationError("a metric total names a metric and no quest item")
        metric = session.exec(
            select(Metric).where(Metric.slug == normalize_slug(total.metric))
        ).first()
        if metric is None:
            raise NotFoundError("metric", total.metric)
        _check_summable(metric)
        return metric.id
    if total.metric is not None:
        raise ValidationError("a session total names no metric")
    if total.item is not None:
        _check_item(index, total.item)
    return None


def _check_item(index: QuestIndex | None, item: ItemKey) -> None:
    if index is None:
        raise ValueError("an index is needed to check a quest item")
    index.row(*item)


def _check_metric_slug(session: Session, slug: str) -> None:
    metric = session.exec(select(Metric).where(Metric.slug == slug)).first()
    if metric is not None:
        _check_summable(metric)


def _metric_for(session: Session, slug: str, template: CatalogMetric) -> Metric:
    metric = session.exec(select(Metric).where(Metric.slug == slug)).first()
    if metric is not None:
        return metric
    return create_metric(
        session,
        template.slug,
        name=template.name,
        value_type=template.value_type,
        unit=template.unit,
        aggregation=Aggregation.SUM,
        direction=Direction.HIGHER_IS_BETTER,
    )


def _check_summable(metric: Metric) -> None:
    if ValueType(metric.value_type) not in SUMMABLE:
        raise ValidationError(f"metric {metric.slug!r} holds values that cannot be added up")
    if metric.archived_at is not None:
        raise ValidationError(f"metric {metric.slug!r} is archived; restore it first")


def _check_window(starts_on: date, ends_on: date) -> None:
    try:
        check_window(starts_on, ends_on)
    except ValueError as error:
        raise ValidationError(str(error)) from error


def _check_tiers(tiers: Sequence[int]) -> tuple[int, ...]:
    try:
        return check_tiers(tiers)
    except ValueError as error:
        raise ValidationError(str(error)) from error


def _check_badge(badge: object) -> None:
    if badge not in BADGES:
        raise ValidationError(f"badge is one of: {', '.join(BADGES)}")


def _required_text(value: object, message: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValidationError(message)
    return value.strip()


def _text(value: object) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValidationError("expected text")
    return value.strip() or None
