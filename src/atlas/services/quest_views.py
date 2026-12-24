"""Read models for the quest screens: Main quests, Ambition, Goal, Side quests, Side quest,
Inbox, Today, and Plan. Every number comes from `atlas.domain.quests` via `QuestIndex`."""

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlmodel import Session

from atlas.domain import QuestStatus, TaskPriority, TaskStatus, TimeBlockStatus
from atlas.domain.instants import as_utc, day_bounds, local_date
from atlas.domain.quests import (
    FORECAST_DAYS,
    TAKES_NO_TIME,
    Activity,
    BlockView,
    Forecast,
    QuestKind,
    RescheduleReason,
    block_minutes,
    forecast,
    is_unconfirmed,
    needs_reschedule,
    next_action,
    overlapping_ids,
    progress_before,
    walk_tasks,
)
from atlas.services.clock import resolve_today
from atlas.services.quests import (
    PINNED_GOALS,
    Above,
    BlockItem,
    ContainerView,
    ItemRef,
    QuestIndex,
    TaskView,
    block_item,
    parent_key,
)
from atlas.settings import load_settings


@dataclass(frozen=True, slots=True)
class ChapterTree:
    chapter: ContainerView
    tasks: list[TaskView]


@dataclass(frozen=True, slots=True)
class MilestoneTree:
    milestone: ContainerView
    chapters: list[ChapterTree]
    tasks: list[TaskView]


@dataclass(frozen=True, slots=True)
class AmbitionSection:
    ambition: ContainerView
    goals: list[ContainerView]
    tasks: list[TaskView]


@dataclass(frozen=True, slots=True)
class MainQuestsView:
    ambitions: list[AmbitionSection]
    independent_goals: list[ContainerView]


@dataclass(frozen=True, slots=True)
class GoalTree:
    goal: ContainerView
    milestones: list[MilestoneTree]
    tasks: list[TaskView]


@dataclass(frozen=True, slots=True)
class MapItem:
    """What the map adds to one item: how it counts toward the items above it (nearest
    first), and, for a goal, how recently it was worked on."""

    above: list[Above]
    activity: Activity | None


@dataclass(frozen=True, slots=True)
class AmbitionTree:
    ambition: ContainerView
    goals: list[GoalTree]
    tasks: list[TaskView]


@dataclass(frozen=True, slots=True)
class QuestMapView:
    """Every ambition's whole tree, then the goals under no ambition. `items` is keyed by
    "kind-id" and holds every goal, milestone, and task in the trees."""

    ambitions: list[AmbitionTree]
    independent_goals: list[GoalTree]
    items: dict[str, MapItem]


@dataclass(frozen=True, slots=True)
class ScheduledBlock:
    block: BlockItem
    task: TaskView


@dataclass(frozen=True, slots=True)
class WeekMinutes:
    start: date
    minutes: float


@dataclass(frozen=True, slots=True)
class PinnedGoal:
    """A goal on Home: where it is on its road, how it moves, and what this week holds for it."""

    goal: ContainerView
    milestones: list[ContainerView]
    activity: Activity
    next_adds: float | None
    """What finishing its next task adds to its progress; None without one."""
    sessions: list[ScheduledBlock]
    """This week's sessions for its tasks, cancelled ones left out, in time order."""
    weeks: list[WeekMinutes]
    """Minutes of finished sessions in each of the last `EFFORT_WEEKS` weeks, oldest first."""
    planned_minutes: float
    """This week's minutes: finished or still to answer or come."""
    done_minutes: float
    gained: float | None
    """Progress gained since Monday."""
    started_on: date
    forecast: Forecast | None


@dataclass(frozen=True, slots=True)
class PinnedGoalsView:
    """The goals on Home, in your order, and every other active goal you could pin."""

    chosen: bool
    """False while you have pinned none: the first active goals show instead."""
    pinned: list[PinnedGoal]
    others: list[ContainerView]
    ambitions: list[ContainerView]
    """The ambitions the pinned goals feed."""


@dataclass(frozen=True, slots=True)
class SideQuestTree:
    side_quest: ContainerView
    chapters: list[ChapterTree]
    tasks: list[TaskView]


@dataclass(frozen=True, slots=True)
class SideQuestsView:
    side_quests: list[ContainerView]
    standalone_tasks: list[TaskView]


@dataclass(frozen=True, slots=True)
class InboxView:
    count: int
    tasks: list[TaskView]


@dataclass(frozen=True, slots=True)
class TodayView:
    date: date
    blocks: list[ScheduledBlock]
    unconfirmed: list[ScheduledBlock]
    due_today: list[TaskView]
    up_next: list[TaskView]


@dataclass(frozen=True, slots=True)
class RescheduleItem:
    task: TaskView
    reason: RescheduleReason
    block: BlockItem | None


@dataclass(frozen=True, slots=True)
class PlanDay:
    """One local day's sessions in minutes, by the day each starts on. `planned_minutes` counts
    every session that holds time, `done_minutes` the ones done."""

    date: date
    planned_minutes: float
    done_minutes: float


@dataclass(frozen=True, slots=True)
class PlanView:
    start: datetime
    end: datetime
    blocks: list[ScheduledBlock]
    not_scheduled: list[TaskView]
    unscheduled: list[TaskView]
    to_reschedule: list[RescheduleItem]
    unconfirmed: list[ScheduledBlock]
    due: list[TaskView]
    days: list[PlanDay]


def main_quests_view(
    session: Session,
    *,
    include_archived: bool = False,
    now: datetime | None = None,
    index: QuestIndex | None = None,
) -> MainQuestsView:
    now = _now(now)
    index = index or QuestIndex(session)
    ambitions = [
        _ambition_section(index, ambition_id, now, include_archived)
        for ambition_id in _roots(index, QuestKind.AMBITION, include_archived)
    ]
    goals = [
        index.container_view(QuestKind.GOAL, goal_id, now)
        for goal_id in _roots(index, QuestKind.GOAL, include_archived)
    ]
    return MainQuestsView(ambitions=ambitions, independent_goals=goals)


def ambition_view(
    session: Session,
    ambition_id: int,
    *,
    include_archived: bool = False,
    now: datetime | None = None,
) -> AmbitionSection:
    return _ambition_section(QuestIndex(session), ambition_id, _now(now), include_archived)


def goal_view(
    session: Session, goal_id: int, *, include_archived: bool = False, now: datetime | None = None
) -> GoalTree:
    return _goal_tree(QuestIndex(session), goal_id, _now(now), include_archived)


def quest_map_view(session: Session, *, now: datetime | None = None) -> QuestMapView:
    """The whole main quest hierarchy in one read, without archived items."""
    now = _now(now)
    index = QuestIndex(session)
    ambitions = [
        AmbitionTree(
            ambition=index.container_view(QuestKind.AMBITION, ambition_id, now),
            goals=[
                _goal_tree(index, goal_id, now, include_archived=False)
                for goal_id in _children(
                    index, QuestKind.AMBITION, ambition_id, QuestKind.GOAL, False
                )
            ],
            tasks=_tasks(index, QuestKind.AMBITION, ambition_id, now, False),
        )
        for ambition_id in _roots(index, QuestKind.AMBITION, False)
    ]
    independent = [
        _goal_tree(index, goal_id, now, include_archived=False)
        for goal_id in _roots(index, QuestKind.GOAL, False)
    ]
    items: dict[str, MapItem] = {}

    def add(kind: QuestKind, item_id: int) -> None:
        items[f"{kind.value}-{item_id}"] = MapItem(
            above=index.above(kind, item_id),
            activity=index.activity(kind, item_id, now) if kind is QuestKind.GOAL else None,
        )

    for tree in [*(goal for section in ambitions for goal in section.goals), *independent]:
        add(QuestKind.GOAL, tree.goal.id)
        for milestone in tree.milestones:
            add(QuestKind.MILESTONE, milestone.milestone.id)
            grouped = [task for group in milestone.chapters for task in group.tasks]
            for task in [*grouped, *milestone.tasks]:
                add(QuestKind.TASK, task.id)
        for task in tree.tasks:
            add(QuestKind.TASK, task.id)
    for section in ambitions:
        for task in section.tasks:
            add(QuestKind.TASK, task.id)
    return QuestMapView(ambitions=ambitions, independent_goals=independent, items=items)


EFFORT_WEEKS = 6


def pinned_goals_view(
    session: Session,
    *,
    as_of: date | None = None,
    now: datetime | None = None,
    index: QuestIndex | None = None,
) -> PinnedGoalsView:
    """The goals pinned to Home, or the first active ones while none is pinned."""
    now = _now(now)
    day = resolve_today(as_of)
    index = index or QuestIndex(session)
    in_order = [
        goal_id
        for ambition_id in _roots(index, QuestKind.AMBITION, False)
        for goal_id in _children(index, QuestKind.AMBITION, ambition_id, QuestKind.GOAL, False)
    ] + _roots(index, QuestKind.GOAL, False)
    rows = [index.row(QuestKind.GOAL, goal_id) for goal_id in in_order]
    active = [row for row in rows if QuestStatus(row.status) is QuestStatus.ACTIVE]
    ranked = sorted(
        (row for row in active if row.pin_rank is not None), key=lambda row: (row.pin_rank, row.id)
    )
    shown = [row.id for row in (ranked or active)[:PINNED_GOALS]]
    pinned = [_pinned_goal(index, goal_id, day, now) for goal_id in shown]
    ambition_ids = dict.fromkeys(
        item.goal.ambition_id for item in pinned if item.goal.ambition_id is not None
    )
    return PinnedGoalsView(
        chosen=bool(ranked),
        pinned=pinned,
        others=[
            index.container_view(QuestKind.GOAL, row.id, now)
            for row in active
            if row.id not in shown
        ],
        ambitions=[index.container_view(QuestKind.AMBITION, key, now) for key in ambition_ids],
    )


def _pinned_goal(index: QuestIndex, goal_id: int, day: date, now: datetime) -> PinnedGoal:
    goal = index.container_view(QuestKind.GOAL, goal_id, now)
    node = index.node(QuestKind.GOAL, goal_id)
    monday = day - timedelta(days=day.weekday())
    mondays = [monday - timedelta(weeks=back) for back in reversed(range(EFFORT_WEEKS))]
    effort = dict.fromkeys(mondays, 0.0)
    sessions: list[ScheduledBlock] = []
    zone = load_settings().timezone
    for task in walk_tasks(node):
        for row in index.blocks.get(task.id, []):
            view = index.block(row)
            started = local_date(view.start_at, zone)
            week = started - timedelta(days=started.weekday())
            if view.status is TimeBlockStatus.COMPLETED and week in effort:
                effort[week] += view.minutes
            if week == monday and view.status is not TimeBlockStatus.CANCELLED:
                sessions.append(_scheduled(index, row, now))
    sessions.sort(key=lambda item: (item.block.start_at, item.block.id))

    # Every figure is as the day ended, so an earlier day never counts what came after it.
    finished_on = index.finished_on(node)
    reached = progress_before(node, finished_on, day + timedelta(days=1))
    on_monday = progress_before(node, finished_on, monday)
    started_on = index.created_on(QuestKind.GOAL, goal_id)
    since = max(started_on, day - timedelta(days=FORECAST_DAYS))
    next_task = goal.next_action
    above = [] if next_task is None else index.above(QuestKind.TASK, next_task.id)
    return PinnedGoal(
        goal=goal,
        milestones=[
            index.container_view(QuestKind.MILESTONE, milestone_id, now)
            for milestone_id in _children(
                index, QuestKind.GOAL, goal_id, QuestKind.MILESTONE, False
            )
        ],
        activity=index.activity(QuestKind.GOAL, goal_id, now),
        next_adds=next(
            (step.adds for step in above if step.item.kind is QuestKind.GOAL),
            None,
        ),
        sessions=sessions,
        weeks=[WeekMinutes(start, minutes) for start, minutes in effort.items()],
        planned_minutes=sum(
            block_minutes(item.block) for item in sessions if item.block.status not in TAKES_NO_TIME
        ),
        done_minutes=effort[monday],
        gained=None if reached is None else reached - (on_monday or 0.0),
        started_on=started_on,
        forecast=forecast(
            reached,
            progress_before(node, finished_on, since),
            (day - since).days,
            day,
            goal.due_on,
            completed=node.completed,
        ),
    )


def side_quests_view(
    session: Session, *, include_archived: bool = False, now: datetime | None = None
) -> SideQuestsView:
    now = _now(now)
    index = QuestIndex(session)
    side_quests = [
        index.container_view(QuestKind.SIDE_QUEST, side_id, now)
        for side_id in _roots(index, QuestKind.SIDE_QUEST, include_archived)
    ]
    standalone = [
        index.task_view(row.id, now)
        for row in _sorted(index.rows[QuestKind.TASK].values())
        if _is_loose(index, row)
        and row.organized_at is not None
        and (include_archived or row.archived_at is None)
    ]
    return SideQuestsView(side_quests=side_quests, standalone_tasks=standalone)


def side_quest_view(
    session: Session,
    side_quest_id: int,
    *,
    include_archived: bool = False,
    now: datetime | None = None,
) -> SideQuestTree:
    now = _now(now)
    index = QuestIndex(session)
    return SideQuestTree(
        side_quest=index.container_view(QuestKind.SIDE_QUEST, side_quest_id, now),
        chapters=_chapters(index, QuestKind.SIDE_QUEST, side_quest_id, now, include_archived),
        tasks=_tasks(index, QuestKind.SIDE_QUEST, side_quest_id, now, include_archived),
    )


def inbox_view(session: Session, *, now: datetime | None = None) -> InboxView:
    """Inbox tasks (no parent, never organized, not archived), newest first."""
    now = _now(now)
    index = QuestIndex(session)
    rows = [
        row
        for row in index.rows[QuestKind.TASK].values()
        if _is_loose(index, row) and row.organized_at is None and row.archived_at is None
    ]
    rows.sort(key=lambda row: (as_utc(row.created_at), row.id), reverse=True)
    return InboxView(count=len(rows), tasks=[index.task_view(row.id, now) for row in rows])


def today_view(
    session: Session,
    *,
    as_of: date | None = None,
    now: datetime | None = None,
    index: QuestIndex | None = None,
) -> TodayView:
    """Today's non-cancelled blocks (local day in ATLAS_TZ), every unconfirmed block, open tasks
    due today or earlier, and the next action of each active goal and side quest."""
    now = _now(now)
    day = resolve_today(as_of)
    start, end = local_day_bounds(day)
    index = index or QuestIndex(session)
    blocks: list[ScheduledBlock] = []
    for rows in index.blocks.values():
        for row in rows:
            view = index.block(row)
            if (
                view.status is not TimeBlockStatus.CANCELLED
                and view.start_at < end
                and view.end_at > start
            ):
                blocks.append(_scheduled(index, row, now))
    blocks.sort(key=lambda item: (item.block.start_at, item.block.id))
    due = [
        row
        for row in index.rows[QuestKind.TASK].values()
        if row.due_on is not None
        and row.due_on <= day
        and TaskStatus(row.status) is not TaskStatus.COMPLETED
        and row.archived_at is None
    ]
    due.sort(key=lambda row: (row.due_on, row.position, row.id))
    scheduled_today = {item.task.id for item in blocks}
    up_next = [action for action in _next_actions(index, now) if action.id not in scheduled_today]
    return TodayView(
        date=day,
        blocks=blocks,
        unconfirmed=_unconfirmed(index, now),
        due_today=[index.task_view(row.id, now) for row in due],
        up_next=up_next,
    )


def plan_view(
    session: Session, *, start: datetime, end: datetime, now: datetime | None = None
) -> PlanView:
    """Every block overlapping [start, end) with its task and parent path, overlaps marked; and
    Not scheduled yet: each active goal's and side quest's Next action with no upcoming session
    (a planned one that has not ended), in Up next order. That list ignores [start, end)."""
    now = _now(now)
    start, end = as_utc(start), as_utc(end)
    index = QuestIndex(session)
    rows = [
        row
        for rows in index.blocks.values()
        for row in rows
        if as_utc(row.start_at) < end and as_utc(row.end_at) > start
    ]
    rows.sort(key=lambda row: (as_utc(row.start_at), row.id))
    overlaps = overlapping_ids([index.block(row) for row in rows])
    today = now.astimezone(load_settings().timezone).date()
    unscheduled: list[Any] = []
    to_reschedule: list[RescheduleItem] = []
    for row in index.rows[QuestKind.TASK].values():
        if not _plannable(index, row):
            continue
        blocks = [index.block(block) for block in index.blocks.get(row.id, [])]
        if any(_upcoming(block, now) for block in index.blocks.get(row.id, [])):
            continue
        due = needs_reschedule(TaskStatus(row.status), blocks, row.due_on, today, now)
        if due is None:
            unscheduled.append(row)
            continue
        last = None
        if due.block is not None:
            last = next(b for b in index.blocks[row.id] if b.id == due.block.id)
        to_reschedule.append(
            RescheduleItem(
                task=index.task_view(row.id, now),
                reason=due.reason,
                block=None if last is None else block_item(last, now),
            )
        )
    unscheduled.sort(key=_unscheduled_order)
    to_reschedule.sort(
        key=lambda item: (
            item.block.end_at if item.block is not None else datetime.max.replace(tzinfo=UTC),
            item.task.id,
        )
    )
    return PlanView(
        start=start,
        end=end,
        blocks=[_scheduled(index, row, now, overlaps=row.id in overlaps) for row in rows],
        not_scheduled=[
            action
            for action in _next_actions(index, now)
            if not any(_upcoming(row, now) for row in index.blocks.get(action.id, []))
        ],
        unscheduled=[index.task_view(row.id, now) for row in unscheduled],
        to_reschedule=to_reschedule,
        unconfirmed=_unconfirmed(index, now),
        due=[index.task_view(row.id, now) for row in _due_between(index, start, end)],
        days=_plan_days([index.block(row) for row in rows], start, end),
    )


def _plan_days(blocks: list[BlockView], start: datetime, end: datetime) -> list[PlanDay]:
    zone = load_settings().timezone
    day = start.astimezone(zone).date()
    last = (end - timedelta(microseconds=1)).astimezone(zone).date()
    planned: dict[date, float] = {}
    done: dict[date, float] = {}
    for block in blocks:
        if block.status in TAKES_NO_TIME:
            continue
        on = block.start_at.astimezone(zone).date()
        planned[on] = planned.get(on, 0) + block_minutes(block)
        if block.status is TimeBlockStatus.COMPLETED:
            done[on] = done.get(on, 0) + block_minutes(block)
    days: list[PlanDay] = []
    while day <= last:
        days.append(PlanDay(day, planned.get(day, 0), done.get(day, 0)))
        day += timedelta(days=1)
    return days


def _unconfirmed(index: QuestIndex, now: datetime) -> list[ScheduledBlock]:
    """Every session still waiting for an answer, on any day, oldest first."""
    rows = [
        row
        for rows in index.blocks.values()
        for row in rows
        if is_unconfirmed(index.block(row), now)
        and index.rows[QuestKind.TASK][row.task_id].archived_at is None
    ]
    rows.sort(key=lambda row: (as_utc(row.start_at), row.id))
    return [_scheduled(index, row, now) for row in rows]


def _due_between(index: QuestIndex, start: datetime, end: datetime) -> list[Any]:
    """Open tasks you can plan whose due date is a local day within [start, end)."""
    zone = load_settings().timezone
    first = start.astimezone(zone).date()
    last = (end - timedelta(microseconds=1)).astimezone(zone).date()
    rows = [
        row
        for row in index.rows[QuestKind.TASK].values()
        if row.due_on is not None and first <= row.due_on <= last and _plannable(index, row)
    ]
    return sorted(rows, key=lambda row: (row.due_on, row.position, row.id))


def _plannable(index: QuestIndex, row: Any) -> bool:
    """An organized, open, non-archived task whose ancestors are all active."""
    if row.organized_at is None or row.archived_at is not None:
        return False
    if TaskStatus(row.status) is TaskStatus.COMPLETED:
        return False
    key = parent_key(QuestKind.TASK, row)
    while key is not None:
        kind, item_id = key
        parent = index.rows[kind][item_id]
        if parent.archived_at is not None:
            return False
        status = getattr(parent, "status", None)
        if status is not None and QuestStatus(status) is not QuestStatus.ACTIVE:
            return False
        key = parent_key(kind, parent)
    return True


_PRIORITY_ORDER = {TaskPriority.HIGH: 0, TaskPriority.NORMAL: 1, TaskPriority.LOW: 2}


def _unscheduled_order(row: Any) -> tuple[Any, ...]:
    """In progress first, then by due date (undated last), priority, and age."""
    return (
        TaskStatus(row.status) is not TaskStatus.IN_PROGRESS,
        row.due_on is None,
        row.due_on or date.max,
        _PRIORITY_ORDER[TaskPriority(row.priority)],
        as_utc(row.created_at),
        row.id,
    )


def _next_actions(index: QuestIndex, now: datetime) -> list[TaskView]:
    """The Next action of each active goal, then each active side quest, once per task."""
    actions: list[TaskView] = []
    seen: set[int] = set()
    for kind in (QuestKind.GOAL, QuestKind.SIDE_QUEST):
        for row in _sorted(index.rows[kind].values()):
            if QuestStatus(row.status) is not QuestStatus.ACTIVE:
                continue
            action = next_action(index.node(kind, row.id), now)
            if action is None or action.id in seen:
                continue
            seen.add(action.id)
            actions.append(index.task_view(action.id, now))
    return actions


def _upcoming(row, now: datetime) -> bool:
    return TimeBlockStatus(row.status) is TimeBlockStatus.SCHEDULED and as_utc(row.end_at) > now


def local_day_bounds(day: date) -> tuple[datetime, datetime]:
    return day_bounds(day, load_settings().timezone)


def _ambition_section(
    index: QuestIndex, ambition_id: int, now: datetime, include_archived: bool
) -> AmbitionSection:
    return AmbitionSection(
        ambition=index.container_view(QuestKind.AMBITION, ambition_id, now),
        goals=[
            index.container_view(QuestKind.GOAL, goal_id, now)
            for goal_id in _children(
                index, QuestKind.AMBITION, ambition_id, QuestKind.GOAL, include_archived
            )
        ],
        tasks=_tasks(index, QuestKind.AMBITION, ambition_id, now, include_archived),
    )


def _goal_tree(index: QuestIndex, goal_id: int, now: datetime, include_archived: bool) -> GoalTree:
    return GoalTree(
        goal=index.container_view(QuestKind.GOAL, goal_id, now),
        milestones=[
            MilestoneTree(
                milestone=index.container_view(QuestKind.MILESTONE, milestone_id, now),
                chapters=_chapters(index, QuestKind.MILESTONE, milestone_id, now, include_archived),
                tasks=_tasks(index, QuestKind.MILESTONE, milestone_id, now, include_archived),
            )
            for milestone_id in _children(
                index, QuestKind.GOAL, goal_id, QuestKind.MILESTONE, include_archived
            )
        ],
        tasks=_tasks(index, QuestKind.GOAL, goal_id, now, include_archived),
    )


def _chapters(
    index: QuestIndex, kind: QuestKind, item_id: int, now: datetime, include_archived: bool
) -> list[ChapterTree]:
    return [
        ChapterTree(
            chapter=index.container_view(QuestKind.CHAPTER, chapter_id, now),
            tasks=_tasks(index, QuestKind.CHAPTER, chapter_id, now, include_archived),
        )
        for chapter_id in _children(index, kind, item_id, QuestKind.CHAPTER, include_archived)
    ]


def _tasks(
    index: QuestIndex, kind: QuestKind, item_id: int, now: datetime, include_archived: bool
) -> list[TaskView]:
    return [
        index.task_view(task_id, now)
        for task_id in _children(index, kind, item_id, QuestKind.TASK, include_archived)
    ]


def _children(
    index: QuestIndex,
    kind: QuestKind,
    item_id: int,
    child_kind: QuestKind,
    include_archived: bool,
) -> list[int]:
    ids = index.ordered_children(kind, item_id, child_kind)
    if include_archived:
        return ids
    return [child_id for child_id in ids if index.row(child_kind, child_id).archived_at is None]


def _roots(index: QuestIndex, kind: QuestKind, include_archived: bool) -> list[int]:
    rows = index.rows[kind].values()
    if kind is QuestKind.GOAL:
        rows = [row for row in rows if row.ambition_id is None]
    return [row.id for row in _sorted(rows) if include_archived or row.archived_at is None]


def _is_loose(index: QuestIndex, row) -> bool:
    return not any(
        getattr(row, column) is not None
        for column in ("ambition_id", "goal_id", "milestone_id", "chapter_id", "side_quest_id")
    )


def _sorted(rows):
    return sorted(rows, key=lambda row: (row.position, row.id))


def _scheduled(index: QuestIndex, row, now: datetime, *, overlaps: bool = False) -> ScheduledBlock:
    return ScheduledBlock(
        block=block_item(row, now, overlaps=overlaps), task=index.task_view(row.task_id, now)
    )


def _now(now: datetime | None) -> datetime:
    return as_utc(now) if now is not None else datetime.now(UTC)


__all__ = [
    "AmbitionSection",
    "QuestMapView",
    "quest_map_view",
    "PlanView",
    "ChapterTree",
    "GoalTree",
    "InboxView",
    "ItemRef",
    "MainQuestsView",
    "MilestoneTree",
    "ScheduledBlock",
    "SideQuestTree",
    "SideQuestsView",
    "TodayView",
    "ambition_view",
    "plan_view",
    "goal_view",
    "inbox_view",
    "main_quests_view",
    "side_quest_view",
    "side_quests_view",
    "today_view",
]
