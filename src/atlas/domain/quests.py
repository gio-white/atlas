"""Quest rules: structure, task status, chapter state, completion, progress, next action, and
time blocks. Pure functions over in-memory values; the services build the trees from rows.

Definitions are in docs/domain/quests.md and docs/domain/time-blocks.md.
"""

from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import date, datetime, timedelta
from enum import StrEnum
from itertools import pairwise
from math import ceil

from atlas.domain.enums import (
    ChapterState,
    ParentKind,
    TaskPriority,
    TaskStatus,
    TimeBlockStatus,
)
from atlas.domain.instants import as_utc, interval_minutes


class QuestKind(StrEnum):
    AMBITION = "ambition"
    GOAL = "goal"
    MILESTONE = "milestone"
    SIDE_QUEST = "side_quest"
    CHAPTER = "chapter"
    TASK = "task"


class QuestRuleError(ValueError):
    """A quest rule was broken (invalid parent, archived parent, completed task, ...)."""


class NeedsOverrideError(QuestRuleError):
    """Completing an item that is not eligible without `override`."""


# --- Structure (plan §4.1) -------------------------------------------------------------------

ALLOWED_PARENTS: dict[QuestKind, frozenset[ParentKind]] = {
    QuestKind.AMBITION: frozenset(),
    QuestKind.GOAL: frozenset({ParentKind.AMBITION}),
    QuestKind.MILESTONE: frozenset({ParentKind.GOAL}),
    QuestKind.SIDE_QUEST: frozenset(),
    QuestKind.CHAPTER: frozenset({ParentKind.MILESTONE, ParentKind.SIDE_QUEST}),
    QuestKind.TASK: frozenset(
        {
            ParentKind.AMBITION,
            ParentKind.GOAL,
            ParentKind.MILESTONE,
            ParentKind.CHAPTER,
            ParentKind.SIDE_QUEST,
        }
    ),
}

PARENT_REQUIRED: frozenset[QuestKind] = frozenset({QuestKind.MILESTONE, QuestKind.CHAPTER})


@dataclass(frozen=True, slots=True)
class ParentRef:
    kind: ParentKind
    id: int
    archived: bool = False


def check_parent(child: QuestKind, parent: ParentRef | None) -> None:
    """Raise `QuestRuleError` unless `parent` may hold a new or moved `child`."""
    if parent is None:
        if child in PARENT_REQUIRED:
            raise QuestRuleError(f"a {_label(child)} needs a parent")
        return
    if parent.kind not in ALLOWED_PARENTS[child]:
        raise QuestRuleError(f"a {_label(child)} cannot belong to a {_label(parent.kind)}")
    if parent.archived:
        raise QuestRuleError(f"{_label(parent.kind)} {parent.id} is archived")


# --- Task status (plan §4.2) -----------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class TaskTimes:
    status: TaskStatus
    started_at: datetime | None = None
    completed_at: datetime | None = None


def transition_task(current: TaskTimes, status: TaskStatus, now: datetime) -> TaskTimes:
    """Move a task to `status`. Any status may go to any other (reopen included).

    `started_at` is stamped the first time the task leaves `todo` and never cleared;
    `completed_at` is set on completion (kept if already completed) and cleared otherwise.
    """
    started_at = current.started_at
    if started_at is None and status is not TaskStatus.TODO:
        started_at = now
    if status is TaskStatus.COMPLETED:
        completed_at = current.completed_at if current.completed_at is not None else now
    else:
        completed_at = None
    return TaskTimes(status=status, started_at=started_at, completed_at=completed_at)


# --- Tree values -----------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class BlockView:
    id: int
    task_id: int
    start_at: datetime
    end_at: datetime
    status: TimeBlockStatus

    @property
    def minutes(self) -> float:
        return block_minutes(self)


@dataclass(frozen=True, slots=True)
class QuestNode:
    """One quest item with its non-archived and archived children.

    For a task `completed` mirrors `status`; for a container it is the stored status. Chapters
    have no stored completion, so their `completed` is always False and their state is computed.
    """

    kind: QuestKind
    id: int
    title: str = ""
    weight: float | None = None
    position: int = 0
    completed: bool = False
    archived: bool = False
    children: tuple["QuestNode", ...] = ()
    status: TaskStatus | None = None
    priority: TaskPriority = TaskPriority.NORMAL
    due_on: date | None = None
    blocks: tuple[BlockView, ...] = field(default=())

    @property
    def is_task(self) -> bool:
        return self.kind is QuestKind.TASK

    def live_children(self) -> list["QuestNode"]:
        return [child for child in self.children if not child.archived]


def tree_order(children: Iterable[QuestNode]) -> list[QuestNode]:
    """Containers first, then direct tasks; each group by (position, id)."""
    return sorted(children, key=lambda node: (node.is_task, node.position, node.id))


def walk_tasks(node: QuestNode) -> Iterator[QuestNode]:
    """Non-archived tasks under `node` in tree order, skipping archived containers."""
    if node.is_task:
        if not node.archived:
            yield node
        return
    for child in tree_order(node.live_children()):
        yield from walk_tasks(child)


# --- Chapter state (plan §4.3) ---------------------------------------------------------------


def chapter_state(task_statuses: Sequence[TaskStatus]) -> ChapterState:
    """State of a chapter from its non-archived tasks. An empty chapter is never completed."""
    if not task_statuses:
        return ChapterState.EMPTY
    if all(status is TaskStatus.COMPLETED for status in task_statuses):
        return ChapterState.COMPLETED
    if any(status is not TaskStatus.TODO for status in task_statuses):
        return ChapterState.IN_PROGRESS
    return ChapterState.NOT_STARTED


def node_chapter_state(node: QuestNode) -> ChapterState:
    return chapter_state([child.status or TaskStatus.TODO for child in node.live_children()])


def is_done(node: QuestNode) -> bool:
    """Whether a child counts as finished for its parent's completion eligibility."""
    if node.kind is QuestKind.CHAPTER:
        return node_chapter_state(node) is ChapterState.COMPLETED
    return node.completed


# --- Completion eligibility (plan §4.4) ------------------------------------------------------


@dataclass(frozen=True, slots=True)
class CompletionCheck:
    eligible: bool
    open_children: tuple[QuestNode, ...]


def completion_check(node: QuestNode) -> CompletionCheck:
    """Eligible when the item has at least one non-archived child and every one is done.

    The item's own stored status is ignored, so a manually completed item still reports its
    open children.
    """
    children = tree_order(node.live_children())
    open_children = tuple(child for child in children if not is_done(child))
    return CompletionCheck(
        eligible=bool(children) and not open_children, open_children=open_children
    )


def completed_with_open_items(node: QuestNode) -> bool:
    return node.completed and not node.is_task and bool(completion_check(node).open_children)


def check_can_complete(node: QuestNode, *, override: bool) -> CompletionCheck:
    """Raise `QuestRuleError` when completing needs `override` and it was not given."""
    if node.kind is QuestKind.CHAPTER:
        raise QuestRuleError("a chapter is completed by its tasks")
    if node.archived:
        raise QuestRuleError(f"{_label(node.kind)} {node.id} is archived")
    check = completion_check(node)
    if node.is_task or check.eligible or override or node.completed:
        return check
    if check.open_children:
        names = ", ".join(f"{_label(child.kind)} {child.title!r}" for child in check.open_children)
        raise NeedsOverrideError(f"not everything is done yet ({names}); pass override to complete")
    raise NeedsOverrideError("nothing has been added yet; pass override to complete")


# --- Progress (plan §4.5) --------------------------------------------------------------------

WEIGHTED_TASK_ROOTS: frozenset[QuestKind] = frozenset({QuestKind.MILESTONE, QuestKind.SIDE_QUEST})
"""Containers whose tasks carry percentage weights. A chapter is a group of tasks inside one of
these: its tasks count straight toward the milestone or side quest, beside its direct tasks."""


def task_shares(weights: Sequence[float | None]) -> list[float]:
    """Each task's share (0..1) of its milestone or side quest, from percentage weights.

    A set weight is a percentage. Tasks with no weight split what is left of 100 evenly (nothing
    when the set weights already reach 100). The result is scaled to add up to 1, so weights
    that drift from 100 (a task moved in or out) still give sensible shares; all zero or none
    set gives every task the same share.
    """
    if not weights:
        return []
    set_total = sum(max(weight, 0.0) for weight in weights if weight is not None)
    unset = sum(1 for weight in weights if weight is None)
    rest = max(100.0 - set_total, 0.0) / unset if unset else 0.0
    effective = [rest if weight is None else max(weight, 0.0) for weight in weights]
    total = sum(effective)
    if total <= 0:
        return [1.0 / len(weights)] * len(weights)
    return [weight / total for weight in effective]


def as_percentages(weights: Sequence[float | None]) -> list[float | None]:
    """Convert relative weights (`None` counts as 1) to percentages adding up to 100, rounded to
    one decimal. All `None` stays all `None` (an even split needs no stored weight)."""
    if all(weight is None for weight in weights):
        return list(weights)
    relative = [1.0 if weight is None else max(weight, 0.0) for weight in weights]
    total = sum(relative)
    if total <= 0:
        return [None] * len(weights)
    return [round(weight / total * 100, 1) for weight in relative]


def child_shares(node: QuestNode) -> dict[tuple[QuestKind, int], float]:
    """How much each item counts toward `node` (0..1, adding up to 1), by (kind, id).

    A milestone, side quest, or chapter shares by task weight, chapters folded in, so its keys are
    tasks. In a goal or ambition every milestone or goal is one equal part, and the loose tasks
    directly on it are together one more part, split evenly between them: ticking off a small
    task never counts as much as a whole goal. With only loose tasks they share everything.
    """
    if node.is_task:
        return {}
    if node.kind in WEIGHTED_TASK_ROOTS or node.kind is QuestKind.CHAPTER:
        tasks = list(walk_tasks(node))
        shares = task_shares([task.weight for task in tasks])
        return {(task.kind, task.id): share for task, share in zip(tasks, shares, strict=True)}
    children = node.live_children()
    loose = sum(1 for child in children if child.is_task)
    parts = len(children) - loose + (1 if loose else 0)
    return {
        (child.kind, child.id): 1 / parts / (loose if child.is_task else 1) for child in children
    }


def progress(node: QuestNode) -> float | None:
    """Progress in [0, 1], or None when a container has nothing under it.

    A task is 1 when completed, else 0 (in progress counts 0). A milestone, side quest, or
    chapter is the weighted share of its completed tasks (chapters folded in, `task_shares`). A
    goal or ambition averages its milestones or goals, its loose tasks together counting as one
    of them (`child_shares`); a child with no progress counts 0. Completing a container by hand
    does not change its progress, except that a completed container with nothing under it
    counts 1.
    """
    if node.is_task:
        return 1.0 if node.completed else 0.0
    if node.kind in WEIGHTED_TASK_ROOTS or node.kind is QuestKind.CHAPTER:
        tasks = list(walk_tasks(node))
        if not tasks:
            return 1.0 if node.completed else None
        shares = child_shares(node)
        return sum(shares[task.kind, task.id] for task in tasks if task.completed)
    children = node.live_children()
    if not children:
        return 1.0 if node.completed else None
    shares = child_shares(node)
    return sum(shares[child.kind, child.id] * (progress(child) or 0.0) for child in children)


Shares = dict[tuple[QuestKind, int], float]


def shares_above(
    chain: Sequence[QuestNode], shares_of: Callable[[QuestNode], Shares] = child_shares
) -> list[float]:
    """How much `chain[0]` counts toward each item above it (0..1), nearest first.

    `chain` runs from the item up to its root, without chapters (their tasks count straight
    toward the milestone or side quest). `shares_of` lets a caller with many items remember each
    parent's `child_shares`.
    """
    share = 1.0
    shares: list[float] = []
    for child, parent in pairwise(chain):
        share *= shares_of(parent).get((child.kind, child.id), 0.0)
        shares.append(share)
    return shares


def finishing_adds(
    chain: Sequence[QuestNode], shares_of: Callable[[QuestNode], Shares] = child_shares
) -> list[float]:
    """What finishing everything left in `chain[0]` adds to the progress of each item above it
    (`shares_above` times what is left). A finished or archived item adds nothing."""
    item = chain[0]
    left = 0.0 if item.completed or item.archived else 1.0 - (progress(item) or 0.0)
    return [share * left for share in shares_above(chain, shares_of)]


@dataclass(frozen=True, slots=True)
class TaskCounts:
    done: int
    total: int


def task_counts(node: QuestNode) -> TaskCounts:
    tasks = list(walk_tasks(node))
    return TaskCounts(done=sum(1 for task in tasks if task.completed), total=len(tasks))


# --- Pace -----------------------------------------------------------------------------------


class PaceState(StrEnum):
    AHEAD = "ahead"
    ON_PACE = "on_pace"
    BEHIND = "behind"
    OVERDUE = "overdue"


PACE_SLACK_DAYS = 7
"""How far progress may run ahead of or behind the straight line and still count as on pace."""


@dataclass(frozen=True, slots=True)
class Pace:
    state: PaceState
    days: int
    """Days ahead or behind the straight line (overdue: days past the date); 0 when on pace."""
    days_left: int
    """Days from today to the date (negative once it has passed)."""
    expected: float
    """Progress the straight line from start to date asks for today, in [0, 1]."""


def pace(
    progress_now: float | None, start: date, due: date | None, today: date, *, completed: bool
) -> Pace | None:
    """Whether a dated item is keeping up with a straight line from `start` to `due`.

    None when there is no date, no progress (nothing under it), or it is completed. Past the
    date with progress below 1: overdue by the days since. Otherwise the lag is (expected −
    progress) × the days from start to date: more than `PACE_SLACK_DAYS` is behind, less than
    minus that is ahead, anything between is on pace.
    """
    if due is None or progress_now is None or completed:
        return None
    span = max((due - start).days, 1)
    elapsed = min(max((today - start).days, 0), span)
    expected = elapsed / span
    days_left = (due - today).days
    if today > due and progress_now < 1:
        return Pace(PaceState.OVERDUE, (today - due).days, days_left, 1.0)
    lag = round((expected - progress_now) * span)
    if lag > PACE_SLACK_DAYS:
        return Pace(PaceState.BEHIND, lag, days_left, expected)
    if lag < -PACE_SLACK_DAYS:
        return Pace(PaceState.AHEAD, -lag, days_left, expected)
    return Pace(PaceState.ON_PACE, 0, days_left, expected)


# --- Movement and forecast -------------------------------------------------------------------


def progress_before(node: QuestNode, finished_on: Mapping[int, date], day: date) -> float | None:
    """`progress` as it stood when local `day` began: tasks finished on or after it count open.

    `finished_on` gives each finished task's local day. The tree itself is today's, so a task
    added, moved, or archived since counts as if it had always been where it is now.
    """

    def rewound(item: QuestNode) -> QuestNode:
        if item.is_task:
            finished = finished_on.get(item.id)
            late = item.completed and finished is not None and finished >= day
            return replace(item, completed=False) if late else item
        return replace(item, children=tuple(rewound(child) for child in item.children))

    return progress(rewound(node))


FORECAST_DAYS = 42
"""A forecast goes by the progress of this many days."""
FORECAST_MIN_DAYS = 7
"""An item younger than this counts as this old, so one early task forecasts nothing wild."""
FORECAST_LIMIT_DAYS = 5 * 365
"""Further away than this says nothing useful."""


@dataclass(frozen=True, slots=True)
class Forecast:
    on: date
    """The day the item is finished if it keeps moving as it has."""
    days_late: int | None
    """Days after its own date (negative: before it); None without a date."""


def forecast(
    progress_now: float | None,
    progress_then: float | None,
    days: int,
    today: date,
    due: date | None,
    *,
    completed: bool,
) -> Forecast | None:
    """When an item is done if it keeps gaining what it gained over the last `days` days.

    None when it is completed or full, gained nothing in that time, or would take longer than
    `FORECAST_LIMIT_DAYS`.
    """
    if completed or progress_now is None or progress_now >= 1:
        return None
    gained = progress_now - (progress_then or 0.0)
    if gained <= 0:
        return None
    left = ceil(round((1 - progress_now) / gained * max(days, FORECAST_MIN_DAYS), 6))
    if left > FORECAST_LIMIT_DAYS:
        return None
    on = today + timedelta(days=left)
    return Forecast(on=on, days_late=None if due is None else (on - due).days)


# --- Activity --------------------------------------------------------------------------------


class Warmth(StrEnum):
    WARM = "warm"
    COLD = "cold"


WARM_DAYS = 7
"""Worked on within this many days: warm."""
COLD_DAYS = 21
"""Nothing for more than this many days: cold."""


@dataclass(frozen=True, slots=True)
class Activity:
    last_worked_on: date | None
    """The last day a task was started or finished or a session was kept; None when never."""
    quiet_days: int
    """Days since then, or since the item was created when nothing has happened yet."""
    warmth: Warmth | None


def activity(worked_on: Iterable[date], created: date, today: date, *, completed: bool) -> Activity:
    """How recently an item was worked on, from the days work happened under it.

    A new item counts from the day it was created, so it never starts cold, and only real work
    makes it warm. A completed item is never cold.
    """
    last = max((day for day in worked_on if day <= today), default=None)
    quiet = max((today - (last or created)).days, 0)
    warmth = None
    if last is not None and quiet <= WARM_DAYS:
        warmth = Warmth.WARM
    elif quiet > COLD_DAYS and not completed:
        warmth = Warmth.COLD
    return Activity(last_worked_on=last, quiet_days=quiet, warmth=warmth)


# --- Next action (plan §4.6) -----------------------------------------------------------------

_PRIORITY_RANK = {TaskPriority.HIGH: 0, TaskPriority.NORMAL: 1, TaskPriority.LOW: 2}


def next_action(node: QuestNode, now: datetime) -> QuestNode | None:
    """The task to work on next under `node`.

    1. The open task with the earliest scheduled block that has not ended yet.
    2. Else the first `in_progress` task in tree order.
    3. Else the first `todo` task by nearest due date (undated last), then higher priority,
       then tree order.
    4. Else None.
    """
    now = as_utc(now)
    tasks = [task for task in walk_tasks(node) if not task.completed]
    upcoming = [
        (as_utc(block.start_at), order, task)
        for order, task in enumerate(tasks)
        for block in task.blocks
        if block.status is TimeBlockStatus.SCHEDULED and as_utc(block.end_at) > now
    ]
    if upcoming:
        return min(upcoming, key=lambda item: (item[0], item[1]))[2]
    for task in tasks:
        if task.status is TaskStatus.IN_PROGRESS:
            return task
    todo = [(order, task) for order, task in enumerate(tasks) if task.status is TaskStatus.TODO]
    if not todo:
        return None
    return min(
        todo,
        key=lambda item: (
            item[1].due_on is None,
            item[1].due_on or date.max,
            _PRIORITY_RANK[item[1].priority],
            item[0],
        ),
    )[1]


# --- Time blocks (plan §4.7) -----------------------------------------------------------------


def block_minutes(block: BlockView) -> float:
    return interval_minutes(block.start_at, block.end_at)


TAKES_NO_TIME = frozenset({TimeBlockStatus.CANCELLED, TimeBlockStatus.MISSED})
"""Block statuses that held no time: left out of planned time and overlaps."""


def planned_minutes(node: QuestNode) -> float:
    """Σ (end − start) over the blocks of the non-archived tasks under `node` that were not
    cancelled and did not go missed.

    Planned time is what was scheduled, never actual effort.
    """
    return sum(
        block_minutes(block)
        for task in walk_tasks(node)
        for block in task.blocks
        if block.status not in TAKES_NO_TIME
    )


def is_unconfirmed(block: BlockView, now: datetime) -> bool:
    """A block still `scheduled` after its end has passed."""
    return block.status is TimeBlockStatus.SCHEDULED and as_utc(block.end_at) <= as_utc(now)


def check_block_window(start_at: datetime, end_at: datetime) -> None:
    if as_utc(end_at) <= as_utc(start_at):
        raise QuestRuleError("a time block must end after it starts")


def check_can_schedule(task_status: TaskStatus, *, task_archived: bool = False) -> None:
    if task_status is TaskStatus.COMPLETED:
        raise QuestRuleError("a completed task takes no new time blocks; reopen it first")
    if task_archived:
        raise QuestRuleError("an archived task takes no new time blocks")


@dataclass(frozen=True, slots=True)
class BlockOutcome:
    block_status: TimeBlockStatus
    task: TaskTimes


def complete_block(task: TaskTimes, now: datetime) -> BlockOutcome:
    """A session happened: the block is completed and a `todo` task moves to `in_progress`.

    Nothing else changes; in particular the task is never completed here.
    """
    if task.status is TaskStatus.TODO:
        task = transition_task(task, TaskStatus.IN_PROGRESS, now)
    return BlockOutcome(block_status=TimeBlockStatus.COMPLETED, task=task)


def check_can_miss(block: BlockView, now: datetime) -> None:
    """ "Didn't happen" is an answer about the past: the session must have started."""
    if block.status is not TimeBlockStatus.SCHEDULED:
        raise QuestRuleError("only a planned session can be marked as didn't happen")
    if as_utc(block.start_at) > as_utc(now):
        raise QuestRuleError("a session that has not started yet can be cancelled, not missed")


def check_can_reopen(block: BlockView, task_status: TaskStatus, *, task_archived: bool) -> None:
    """Back to planned: undoes done, didn't happen, or cancelled while the task is still open."""
    if block.status is TimeBlockStatus.SCHEDULED:
        raise QuestRuleError("this session is already planned")
    check_can_schedule(task_status, task_archived=task_archived)


def frees_on_close(block: BlockView, now: datetime) -> bool:
    """Finishing or archiving a task calls off its sessions still ahead. One that has started is
    left for you to answer."""
    return block.status is TimeBlockStatus.SCHEDULED and as_utc(block.start_at) > as_utc(now)


@dataclass(frozen=True, slots=True)
class SessionsKept:
    kept: int
    total: int


def sessions_kept(
    blocks: Sequence[BlockView], start: datetime, end: datetime, now: datetime
) -> SessionsKept:
    """Of the sessions starting in [start, end) that are due an answer, how many were done.

    Due an answer: done, didn't happen, or still `scheduled` after its end (unconfirmed).
    Cancelled sessions are left out, and so is a planned session that has not ended yet. A
    session marked done before its end counts as kept straight away.
    """
    kept = total = 0
    for block in blocks:
        if not as_utc(start) <= as_utc(block.start_at) < as_utc(end):
            continue
        if block.status is TimeBlockStatus.COMPLETED:
            kept += 1
            total += 1
        elif block.status is TimeBlockStatus.MISSED or is_unconfirmed(block, now):
            total += 1
    return SessionsKept(kept=kept, total=total)


def overlapping_ids(blocks: Sequence[BlockView]) -> frozenset[int]:
    """Ids of blocks that hold time (`TAKES_NO_TIME` aside) and overlap another such block."""
    live = sorted(
        (block for block in blocks if block.status not in TAKES_NO_TIME),
        key=lambda block: as_utc(block.start_at),
    )
    found: set[int] = set()
    for index, block in enumerate(live):
        for other in live[index + 1 :]:
            if as_utc(other.start_at) >= as_utc(block.end_at):
                break
            found.update({block.id, other.id})
    return frozenset(found)


class RescheduleReason(StrEnum):
    """Why an open task with no upcoming session needs a new time."""

    UNCONFIRMED = "unconfirmed"
    MISSED = "missed"
    OVERDUE = "overdue"


@dataclass(frozen=True, slots=True)
class Reschedule:
    reason: RescheduleReason
    block: BlockView | None
    """The last session that ended (unconfirmed or missed); None when only the due date passed."""


def needs_reschedule(
    task_status: TaskStatus,
    blocks: Sequence[BlockView],
    due_on: date | None,
    today: date,
    now: datetime,
) -> Reschedule | None:
    """An open task whose time has gone by and that has nothing planned next.

    None for a completed task, or one with an upcoming session (scheduled and not ended).
    Otherwise, by its last session to end that was not cancelled or done: still `scheduled`
    after its end → unconfirmed, `missed` → missed. With no such session, a due date before
    today → overdue (also after a done session: the task is still open past its date). Anything
    else needs nothing.
    """
    if task_status is TaskStatus.COMPLETED:
        return None
    if any(
        block.status is TimeBlockStatus.SCHEDULED and as_utc(block.end_at) > as_utc(now)
        for block in blocks
    ):
        return None
    ended = sorted(
        (
            block
            for block in blocks
            if block.status is not TimeBlockStatus.CANCELLED and as_utc(block.end_at) <= as_utc(now)
        ),
        key=lambda block: (as_utc(block.end_at), block.id),
    )
    last = ended[-1] if ended else None
    if last is not None and last.status is TimeBlockStatus.SCHEDULED:
        return Reschedule(RescheduleReason.UNCONFIRMED, last)
    if last is not None and last.status is TimeBlockStatus.MISSED:
        return Reschedule(RescheduleReason.MISSED, last)
    if due_on is not None and due_on < today:
        return Reschedule(RescheduleReason.OVERDUE, None)
    return None


def _label(kind: QuestKind | ParentKind) -> str:
    return str(kind).replace("_", " ")
