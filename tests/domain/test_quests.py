from datetime import UTC, date, datetime, timedelta

import pytest

from atlas.domain import ChapterState, ParentKind, TaskPriority, TaskStatus, TimeBlockStatus
from atlas.domain.quests import (
    BlockView,
    Forecast,
    PaceState,
    ParentRef,
    QuestKind,
    QuestNode,
    QuestRuleError,
    TaskTimes,
    Warmth,
    activity,
    as_percentages,
    chapter_state,
    check_block_window,
    check_can_complete,
    check_can_miss,
    check_can_schedule,
    check_parent,
    child_shares,
    complete_block,
    completed_with_open_items,
    completion_check,
    finishing_adds,
    forecast,
    is_unconfirmed,
    next_action,
    node_chapter_state,
    overlapping_ids,
    pace,
    planned_minutes,
    progress,
    progress_before,
    sessions_kept,
    task_counts,
    task_shares,
    transition_task,
)

NOW = datetime(2026, 11, 8, 12, 0, tzinfo=UTC)
_ids = iter(range(1, 10_000))


def task(
    status: TaskStatus = TaskStatus.TODO,
    *,
    weight: float | None = None,
    position: int = 0,
    archived: bool = False,
    priority: TaskPriority = TaskPriority.NORMAL,
    due_on: date | None = None,
    blocks: tuple[BlockView, ...] = (),
    title: str = "",
) -> QuestNode:
    return QuestNode(
        kind=QuestKind.TASK,
        id=next(_ids),
        title=title,
        weight=weight,
        position=position,
        completed=status is TaskStatus.COMPLETED,
        archived=archived,
        status=status,
        priority=priority,
        due_on=due_on,
        blocks=blocks,
    )


def node(kind: QuestKind, *children: QuestNode, **fields) -> QuestNode:
    return QuestNode(kind=kind, id=next(_ids), children=tuple(children), **fields)


def block(
    start: datetime,
    minutes: int = 60,
    status: TimeBlockStatus = TimeBlockStatus.SCHEDULED,
) -> BlockView:
    return BlockView(
        id=next(_ids),
        task_id=0,
        start_at=start,
        end_at=start + timedelta(minutes=minutes),
        status=status,
    )


DONE = TaskStatus.COMPLETED
DOING = TaskStatus.IN_PROGRESS


# --- Structure -------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("child", "parent"),
    [
        (QuestKind.GOAL, None),
        (QuestKind.GOAL, ParentKind.AMBITION),
        (QuestKind.MILESTONE, ParentKind.GOAL),
        (QuestKind.CHAPTER, ParentKind.MILESTONE),
        (QuestKind.CHAPTER, ParentKind.SIDE_QUEST),
        (QuestKind.TASK, None),
        (QuestKind.TASK, ParentKind.AMBITION),
        (QuestKind.TASK, ParentKind.GOAL),
        (QuestKind.TASK, ParentKind.MILESTONE),
        (QuestKind.TASK, ParentKind.CHAPTER),
        (QuestKind.TASK, ParentKind.SIDE_QUEST),
    ],
)
def test_allowed_parents(child, parent):
    check_parent(child, None if parent is None else ParentRef(parent, 1))


@pytest.mark.parametrize(
    ("child", "parent"),
    [
        (QuestKind.MILESTONE, None),
        (QuestKind.CHAPTER, None),
        (QuestKind.GOAL, ParentKind.GOAL),
        (QuestKind.GOAL, ParentKind.SIDE_QUEST),
        (QuestKind.MILESTONE, ParentKind.AMBITION),
        (QuestKind.MILESTONE, ParentKind.SIDE_QUEST),
        (QuestKind.CHAPTER, ParentKind.GOAL),
        (QuestKind.CHAPTER, ParentKind.CHAPTER),
        (QuestKind.AMBITION, ParentKind.AMBITION),
        (QuestKind.SIDE_QUEST, ParentKind.GOAL),
    ],
)
def test_invalid_parents_are_rejected(child, parent):
    with pytest.raises(QuestRuleError):
        check_parent(child, None if parent is None else ParentRef(parent, 1))


def test_archived_parent_takes_no_children():
    with pytest.raises(QuestRuleError, match="archived"):
        check_parent(QuestKind.TASK, ParentRef(ParentKind.CHAPTER, 3, archived=True))


# --- Task status -----------------------------------------------------------------------------


def test_leaving_todo_stamps_started_at_once():
    started = transition_task(TaskTimes(TaskStatus.TODO), DOING, NOW)
    assert started == TaskTimes(DOING, started_at=NOW)
    later = NOW + timedelta(days=1)
    back = transition_task(started, TaskStatus.TODO, later)
    assert back.started_at == NOW
    again = transition_task(back, DOING, later)
    assert again.started_at == NOW


def test_completion_sets_and_reopen_clears_completed_at():
    done = transition_task(TaskTimes(TaskStatus.TODO), DONE, NOW)
    assert (done.started_at, done.completed_at) == (NOW, NOW)
    still = transition_task(done, DONE, NOW + timedelta(hours=1))
    assert still.completed_at == NOW
    reopened = transition_task(done, TaskStatus.TODO, NOW + timedelta(hours=2))
    assert reopened.completed_at is None
    assert reopened.started_at == NOW


# --- Chapter state ---------------------------------------------------------------------------


def test_chapter_states():
    assert chapter_state([]) is ChapterState.EMPTY
    assert chapter_state([TaskStatus.TODO, TaskStatus.TODO]) is ChapterState.NOT_STARTED
    assert chapter_state([TaskStatus.TODO, DOING]) is ChapterState.IN_PROGRESS
    assert chapter_state([TaskStatus.TODO, DONE]) is ChapterState.IN_PROGRESS
    assert chapter_state([DONE, DONE]) is ChapterState.COMPLETED


def test_criterion_15_chapter_with_all_tasks_completed_is_completed():
    chapter = node(QuestKind.CHAPTER, task(DONE), task(DONE), task(DONE, archived=False))
    assert node_chapter_state(chapter) is ChapterState.COMPLETED


def test_criterion_16_empty_chapter_is_not_completed():
    empty = node(QuestKind.CHAPTER)
    only_archived = node(QuestKind.CHAPTER, task(DONE, archived=True))
    assert node_chapter_state(empty) is ChapterState.EMPTY
    assert node_chapter_state(only_archived) is ChapterState.EMPTY
    milestone = node(QuestKind.MILESTONE, empty)
    assert completion_check(milestone).eligible is False


# --- Completion ------------------------------------------------------------------------------


def test_criterion_17_milestone_considers_chapters_and_direct_tasks():
    done_chapter = node(QuestKind.CHAPTER, task(DONE))
    open_task = task(TaskStatus.TODO, title="Apply")
    milestone = node(QuestKind.MILESTONE, done_chapter, open_task)
    check = completion_check(milestone)
    assert check.eligible is False
    assert check.open_children == (open_task,)

    open_chapter = node(QuestKind.CHAPTER, task(DONE), task(DOING))
    milestone = node(QuestKind.MILESTONE, open_chapter, task(DONE))
    assert completion_check(milestone).open_children == (open_chapter,)

    milestone = node(QuestKind.MILESTONE, done_chapter, task(DONE))
    assert completion_check(milestone).eligible is True


def test_criterion_18_goal_considers_milestones_and_direct_tasks():
    done_milestone = node(QuestKind.MILESTONE, completed=True)
    goal = node(QuestKind.GOAL, done_milestone, task(TaskStatus.TODO))
    assert completion_check(goal).eligible is False
    open_milestone = node(QuestKind.MILESTONE, task(DONE))
    goal = node(QuestKind.GOAL, open_milestone, task(DONE))
    assert completion_check(goal).open_children == (open_milestone,)
    goal = node(QuestKind.GOAL, done_milestone, task(DONE))
    assert completion_check(goal).eligible is True


def test_ambition_considers_goals_and_direct_tasks():
    ambition = node(QuestKind.AMBITION, node(QuestKind.GOAL, completed=True), task(DONE))
    assert completion_check(ambition).eligible is True
    ambition = node(QuestKind.AMBITION, node(QuestKind.GOAL), task(DONE))
    assert completion_check(ambition).eligible is False


def test_archived_children_do_not_block_or_count():
    goal = node(QuestKind.GOAL, task(DONE), task(TaskStatus.TODO, archived=True))
    assert completion_check(goal).eligible is True
    assert completion_check(node(QuestKind.GOAL, task(DONE, archived=True))).eligible is False


def test_criterion_19_manual_completion_needs_override_and_reports_open_items():
    open_task = task(TaskStatus.TODO, title="Find a flat")
    goal = node(QuestKind.GOAL, task(DONE), open_task, title="Move")
    with pytest.raises(QuestRuleError, match="override"):
        check_can_complete(goal, override=False)
    check_can_complete(goal, override=True)
    completed = node(QuestKind.GOAL, task(DONE), open_task, completed=True)
    assert completed_with_open_items(completed) is True
    assert completion_check(completed).open_children == (open_task,)
    # Completing by hand is a decision, not a measurement: progress stays what the tasks say.
    assert progress(completed) == 0.5
    assert progress(node(QuestKind.MILESTONE, completed=True)) == 1.0


def test_completing_an_empty_container_needs_override():
    with pytest.raises(QuestRuleError, match="nothing"):
        check_can_complete(node(QuestKind.SIDE_QUEST), override=False)
    assert completed_with_open_items(node(QuestKind.SIDE_QUEST, completed=True)) is False


def test_chapters_and_archived_items_cannot_be_completed():
    with pytest.raises(QuestRuleError, match="chapter"):
        check_can_complete(node(QuestKind.CHAPTER, task(DONE)), override=True)
    with pytest.raises(QuestRuleError, match="archived"):
        check_can_complete(node(QuestKind.GOAL, task(DONE), archived=True), override=True)


def test_reaching_100_percent_never_completes():
    goal = node(QuestKind.GOAL, task(DONE))
    assert progress(goal) == 1.0
    assert goal.completed is False


# --- Progress --------------------------------------------------------------------------------


def test_progress_of_tasks_counts_in_progress_as_zero():
    assert progress(task(DONE)) == 1.0
    assert progress(task(DOING)) == 0.0
    assert progress(task(TaskStatus.TODO)) == 0.0


def test_container_without_children_is_not_broken_down_yet():
    assert progress(node(QuestKind.AMBITION)) is None
    assert progress(node(QuestKind.GOAL, task(DONE, archived=True))) is None


def test_goal_progress_is_the_plain_average_of_its_children():
    goal = node(
        QuestKind.GOAL,
        node(QuestKind.MILESTONE, task(DONE), task(TaskStatus.TODO), weight=3),
        task(DONE),
    )
    # Weights above tasks are ignored: milestone 0.5 and task 1, averaged.
    assert progress(goal) == pytest.approx(0.75)


def test_loose_tasks_together_count_as_one_part():
    goal = node(QuestKind.GOAL, task(DONE), task(TaskStatus.TODO))
    loose_done, loose_open = task(DONE), task(TaskStatus.TODO)
    ambition = node(QuestKind.AMBITION, goal, loose_done, loose_open)
    shares = child_shares(ambition)
    assert shares[goal.kind, goal.id] == pytest.approx(0.5)
    assert shares[loose_done.kind, loose_done.id] == pytest.approx(0.25)
    assert sum(shares.values()) == pytest.approx(1)
    # The goal is half done and so are the loose tasks.
    assert progress(ambition) == pytest.approx(0.5)


def test_only_loose_tasks_share_everything_and_archived_ones_count_for_nothing():
    goal = node(
        QuestKind.GOAL,
        task(DONE),
        task(TaskStatus.TODO),
        task(TaskStatus.TODO, archived=True),
        node(QuestKind.MILESTONE, archived=True),
    )
    assert progress(goal) == pytest.approx(0.5)
    assert len(child_shares(goal)) == 2


def test_finishing_adds_to_every_item_above():
    first = task(TaskStatus.TODO)
    milestone = node(QuestKind.MILESTONE, node(QuestKind.CHAPTER, first), task(DONE))
    goal = node(QuestKind.GOAL, milestone, node(QuestKind.MILESTONE))
    ambition = node(QuestKind.AMBITION, goal, node(QuestKind.GOAL), task(TaskStatus.TODO))
    adds = finishing_adds([first, milestone, goal, ambition])
    assert adds == pytest.approx([1 / 2, 1 / 4, 1 / 12])
    # The milestone is half done already, so finishing it adds the other half.
    assert finishing_adds([milestone, goal, ambition]) == pytest.approx([1 / 4, 1 / 12])
    assert finishing_adds([task(DONE), goal]) == [0.0]
    assert finishing_adds([ambition]) == []


def test_activity_is_warm_for_a_week_and_cold_after_three():
    today = date(2026, 12, 22)

    def at(*days: int, created: int = 90, completed: bool = False):
        worked = [today - timedelta(days=day) for day in days]
        return activity(worked, today - timedelta(days=created), today, completed=completed)

    assert at(30, 7).warmth is Warmth.WARM
    assert at(30, 7).last_worked_on == date(2026, 12, 15)
    assert at(8).warmth is None
    assert at(21).warmth is None
    assert at(22).warmth is Warmth.COLD
    assert at(22, completed=True).warmth is None
    # Nothing done yet: counted from the day it was created, and never warm.
    fresh = at(created=3)
    assert (fresh.last_worked_on, fresh.quiet_days, fresh.warmth) == (None, 3, None)
    assert at(created=22).warmth is Warmth.COLD


def test_task_weights_are_percentages_of_their_milestone():
    milestone = node(QuestKind.MILESTONE, task(DONE, weight=70), task(TaskStatus.TODO, weight=30))
    assert progress(milestone) == pytest.approx(0.7)


def test_missing_progress_counts_as_zero_inside_a_parent():
    goal = node(QuestKind.GOAL, node(QuestKind.MILESTONE), task(DONE))
    assert progress(goal) == 0.5


def test_completed_container_keeps_its_real_progress():
    ambition = node(
        QuestKind.AMBITION,
        node(QuestKind.GOAL, task(TaskStatus.TODO), completed=True),
        task(DONE),
    )
    assert progress(ambition) == 0.5


def test_chapters_are_groups_their_tasks_count_toward_the_milestone():
    milestone = node(
        QuestKind.MILESTONE,
        node(QuestKind.CHAPTER, task(DONE), task(DONE), task(TaskStatus.TODO), task(DOING)),
        node(QuestKind.CHAPTER),
        task(TaskStatus.TODO),
    )
    # Five tasks, two done; the empty chapter adds nothing.
    assert progress(milestone) == pytest.approx(2 / 5)


def test_task_shares():
    assert task_shares([None, None]) == [0.5, 0.5]
    assert task_shares([60, None, None]) == pytest.approx([0.6, 0.2, 0.2])
    assert task_shares([100, None]) == pytest.approx([1.0, 0.0])
    # Drifted from 100 (a task moved out): scaled back to a whole.
    assert task_shares([30, 30]) == pytest.approx([0.5, 0.5])
    assert task_shares([0, 0]) == [0.5, 0.5]
    assert task_shares([]) == []


def test_as_percentages():
    assert as_percentages([None, None]) == [None, None]
    assert as_percentages([3, None]) == [75.0, 25.0]
    assert as_percentages([2, 1, 1]) == [50.0, 25.0, 25.0]


def test_counts():
    goal = node(
        QuestKind.GOAL,
        node(QuestKind.MILESTONE, task(DONE), task()),
        node(QuestKind.MILESTONE, task(DONE), archived=True),
        task(DONE),
    )
    counts = task_counts(goal)
    assert (counts.done, counts.total) == (2, 3)


def test_pace():
    start, due = date(2026, 1, 1), date(2026, 12, 27)  # 360 days
    mid = date(2026, 6, 30)  # 180 days in: the line asks for 0.5
    assert pace(0.5, start, due, mid, completed=False).state is PaceState.ON_PACE
    behind = pace(0.2, start, due, mid, completed=False)
    assert (behind.state, behind.days) == (PaceState.BEHIND, 108)
    ahead = pace(0.9, start, due, mid, completed=False)
    assert (ahead.state, ahead.days) == (PaceState.AHEAD, 144)
    late = pace(0.9, start, due, date(2027, 1, 6), completed=False)
    assert (late.state, late.days, late.days_left) == (PaceState.OVERDUE, 10, -10)
    assert pace(0.5, start, None, mid, completed=False) is None
    assert pace(None, start, due, mid, completed=False) is None
    assert pace(0.5, start, due, mid, completed=True) is None


def test_criterion_21_missing_levels_are_fine():
    shapes = [
        node(QuestKind.AMBITION),
        node(QuestKind.AMBITION, task(DONE)),
        node(QuestKind.AMBITION, node(QuestKind.GOAL)),
        node(QuestKind.GOAL, task()),
        node(QuestKind.GOAL, node(QuestKind.MILESTONE, task())),
        node(QuestKind.GOAL, node(QuestKind.MILESTONE, node(QuestKind.CHAPTER, task()))),
        node(QuestKind.SIDE_QUEST, task()),
        node(QuestKind.SIDE_QUEST, node(QuestKind.CHAPTER, task()), task()),
    ]
    for shape in shapes:
        progress(shape)
        completion_check(shape)
        next_action(shape, NOW)
        planned_minutes(shape)
        task_counts(shape)


# --- Next action -----------------------------------------------------------------------------


def test_next_action_prefers_the_earliest_upcoming_block():
    later = task(blocks=(block(NOW + timedelta(hours=3)),))
    sooner = task(DOING, blocks=(block(NOW + timedelta(hours=1)),))
    past = task(blocks=(block(NOW - timedelta(hours=3)),))
    cancelled = task(blocks=(block(NOW, status=TimeBlockStatus.CANCELLED),))
    goal = node(QuestKind.GOAL, later, sooner, past, cancelled)
    assert next_action(goal, NOW) is sooner


def test_next_action_counts_a_block_in_progress_now():
    running = task(blocks=(block(NOW - timedelta(minutes=30)),))
    goal = node(QuestKind.GOAL, task(blocks=(block(NOW + timedelta(hours=1)),)), running)
    assert next_action(goal, NOW) is running


def test_next_action_falls_back_to_first_in_progress_in_tree_order():
    first = task(DOING, position=0)
    second = task(DOING, position=1)
    milestone = node(QuestKind.MILESTONE, second, first, position=0)
    goal = node(QuestKind.GOAL, task(DOING, position=0), milestone)
    # containers come before direct tasks in tree order
    assert next_action(goal, NOW) is first


def test_next_action_then_todo_by_due_date_then_priority():
    undated_high = task(priority=TaskPriority.HIGH)
    due_later = task(due_on=date(2026, 11, 20), priority=TaskPriority.HIGH)
    due_soon_low = task(due_on=date(2026, 11, 10), priority=TaskPriority.LOW)
    due_soon_high = task(due_on=date(2026, 11, 10), priority=TaskPriority.HIGH, position=5)
    goal = node(QuestKind.GOAL, undated_high, due_later, due_soon_low, due_soon_high)
    assert next_action(goal, NOW) is due_soon_high


def test_next_action_none_when_everything_is_done():
    assert next_action(node(QuestKind.GOAL, task(DONE)), NOW) is None
    assert next_action(node(QuestKind.GOAL), NOW) is None


def test_completed_task_with_a_block_is_never_next():
    done = task(DONE, blocks=(block(NOW + timedelta(hours=1)),))
    todo = task()
    assert next_action(node(QuestKind.SIDE_QUEST, done, todo), NOW) is todo


# --- Time blocks -----------------------------------------------------------------------------


def test_planned_minutes_sums_non_cancelled_blocks_up_the_tree():
    goal = node(
        QuestKind.GOAL,
        node(
            QuestKind.MILESTONE,
            task(blocks=(block(NOW, 90), block(NOW, 30, TimeBlockStatus.CANCELLED))),
        ),
        task(blocks=(block(NOW, 45, TimeBlockStatus.COMPLETED),)),
        task(archived=True, blocks=(block(NOW, 600),)),
    )
    assert planned_minutes(goal) == 135


def test_unconfirmed_blocks():
    ended = block(NOW - timedelta(hours=2), 60)
    running = block(NOW - timedelta(minutes=30), 60)
    confirmed = block(NOW - timedelta(hours=2), 60, TimeBlockStatus.COMPLETED)
    assert is_unconfirmed(ended, NOW) is True
    assert is_unconfirmed(running, NOW) is False
    assert is_unconfirmed(confirmed, NOW) is False
    naive = BlockView(1, 1, datetime(2026, 11, 8, 9), datetime(2026, 11, 8, 10), ended.status)
    assert is_unconfirmed(naive, NOW) is True


def test_criterion_14_completing_a_block_moves_todo_to_in_progress_only():
    outcome = complete_block(TaskTimes(TaskStatus.TODO), NOW)
    assert outcome.block_status is TimeBlockStatus.COMPLETED
    assert outcome.task == TaskTimes(DOING, started_at=NOW)
    doing = TaskTimes(DOING, started_at=NOW - timedelta(days=1))
    assert complete_block(doing, NOW).task == doing
    done = TaskTimes(DONE, started_at=NOW, completed_at=NOW)
    assert complete_block(done, NOW).task == done


def test_block_window_and_scheduling_rules():
    with pytest.raises(QuestRuleError):
        check_block_window(NOW, NOW)
    check_block_window(NOW, NOW + timedelta(minutes=1))
    with pytest.raises(QuestRuleError, match="reopen"):
        check_can_schedule(DONE)
    with pytest.raises(QuestRuleError, match="archived"):
        check_can_schedule(TaskStatus.TODO, task_archived=True)
    check_can_schedule(DOING)


def test_overlapping_blocks_are_marked():
    a = block(NOW, 60)
    b = block(NOW + timedelta(minutes=30), 60)
    c = block(NOW + timedelta(hours=2), 30)
    d = block(NOW + timedelta(minutes=10), 10, TimeBlockStatus.CANCELLED)
    assert overlapping_ids([a, b, c, d]) == {a.id, b.id}


def test_missed_blocks_hold_no_time():
    goal = node(
        QuestKind.GOAL,
        task(blocks=(block(NOW, 60), block(NOW, 30, TimeBlockStatus.MISSED))),
    )
    assert planned_minutes(goal) == 60
    a = block(NOW, 60)
    missed = block(NOW + timedelta(minutes=30), 60, TimeBlockStatus.MISSED)
    assert overlapping_ids([a, missed]) == frozenset()


def test_only_a_planned_session_that_has_started_can_be_missed():
    check_can_miss(block(NOW - timedelta(hours=2)), NOW)
    check_can_miss(block(NOW - timedelta(minutes=10)), NOW)
    with pytest.raises(QuestRuleError, match="not started"):
        check_can_miss(block(NOW + timedelta(minutes=1)), NOW)
    for status in (TimeBlockStatus.COMPLETED, TimeBlockStatus.CANCELLED, TimeBlockStatus.MISSED):
        with pytest.raises(QuestRuleError, match="only a planned session"):
            check_can_miss(block(NOW - timedelta(hours=2), status=status), NOW)


def test_sessions_kept_counts_done_out_of_sessions_due_an_answer():
    week_start = NOW - timedelta(days=3)
    week_end = NOW + timedelta(hours=12)
    blocks = [
        block(NOW - timedelta(days=2), status=TimeBlockStatus.COMPLETED),
        block(NOW - timedelta(days=1), status=TimeBlockStatus.COMPLETED),
        block(NOW - timedelta(days=1, hours=3), status=TimeBlockStatus.MISSED),
        block(NOW - timedelta(hours=3)),  # unconfirmed: ended, never answered
        block(NOW - timedelta(hours=5), status=TimeBlockStatus.CANCELLED),
        block(NOW - timedelta(minutes=30)),  # still running
        block(NOW + timedelta(hours=2)),  # later today
        block(NOW + timedelta(hours=1), status=TimeBlockStatus.COMPLETED),  # done early
        block(NOW - timedelta(days=4), status=TimeBlockStatus.COMPLETED),  # last week
    ]
    result = sessions_kept(blocks, week_start, week_end, NOW)
    assert (result.kept, result.total) == (3, 5)
    assert sessions_kept([], week_start, week_end, NOW).total == 0


def test_progress_before_counts_later_finishes_as_open():
    early, late = task(TaskStatus.COMPLETED), task(TaskStatus.COMPLETED)
    goal = node(QuestKind.GOAL, node(QuestKind.MILESTONE, early, late, task(), task()))
    finished = {early.id: date(2026, 11, 2), late.id: date(2026, 11, 9)}
    assert progress(goal) == 0.5
    assert progress_before(goal, finished, date(2026, 11, 10)) == 0.5
    assert progress_before(goal, finished, date(2026, 11, 9)) == 0.25
    assert progress_before(goal, finished, date(2026, 11, 1)) == 0


def test_forecast_keeps_the_pace_of_the_days_behind():
    today = date(2026, 11, 12)

    def at(now, then, days=30, due=None, *, completed=False):
        return forecast(now, then, days, today, due, completed=completed)

    due = today + timedelta(days=20)
    assert at(0.5, 0.0, due=due) == Forecast(on=today + timedelta(days=30), days_late=10)
    assert at(0.5, 0.25).on == today + timedelta(days=60)
    assert at(0.5, 0.0).days_late is None
    # One day old and a tenth done is not nine days from the end.
    assert at(0.1, 0.0, days=1).on == today + timedelta(days=63)
    assert at(0.5, 0.5) is None
    assert at(None, None) is None
    assert at(1.0, 0.5) is None
    assert at(0.5, 0.0, completed=True) is None
    assert at(0.01, 0.0, days=42) is None
