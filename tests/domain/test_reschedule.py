from datetime import UTC, date, datetime, timedelta

from atlas.domain import TaskStatus, TimeBlockStatus
from atlas.domain.quests import BlockView, RescheduleReason, needs_reschedule

NOW = datetime(2026, 11, 8, 12, 0, tzinfo=UTC)
TODAY = date(2026, 11, 8)
HOUR = timedelta(hours=1)


def block(id_: int, start: datetime, status: TimeBlockStatus = TimeBlockStatus.SCHEDULED):
    return BlockView(id=id_, task_id=1, start_at=start, end_at=start + HOUR, status=status)


def check(blocks, due_on=None, status=TaskStatus.TODO):
    return needs_reschedule(status, blocks, due_on, TODAY, NOW)


def test_an_ended_session_never_confirmed_needs_a_new_time():
    found = check([block(1, NOW - 5 * HOUR), block(2, NOW - 3 * HOUR)])
    assert found is not None
    assert found.reason is RescheduleReason.UNCONFIRMED
    assert found.block is not None and found.block.id == 2


def test_a_session_that_did_not_happen_needs_a_new_time():
    found = check([block(1, NOW - 3 * HOUR, TimeBlockStatus.MISSED)])
    assert found is not None and found.reason is RescheduleReason.MISSED


def test_an_upcoming_or_running_session_means_nothing_to_do():
    assert check([block(1, NOW - 3 * HOUR), block(2, NOW + HOUR)]) is None
    assert check([block(1, NOW - timedelta(minutes=30))]) is None


def test_cancelled_sessions_are_ignored_and_a_past_due_date_is_overdue():
    cancelled = block(1, NOW - 3 * HOUR, TimeBlockStatus.CANCELLED)
    assert check([cancelled]) is None
    found = check([cancelled], due_on=TODAY - timedelta(days=1))
    assert found is not None
    assert found.reason is RescheduleReason.OVERDUE and found.block is None


def test_due_today_is_not_overdue_and_completed_tasks_never_need_one():
    assert check([], due_on=TODAY) is None
    assert check([block(1, NOW - 3 * HOUR)], status=TaskStatus.COMPLETED) is None


def test_a_done_session_settles_it_until_the_due_date_passes():
    done = block(1, NOW - 3 * HOUR, TimeBlockStatus.COMPLETED)
    assert check([done]) is None
    found = check([done], due_on=TODAY - timedelta(days=2))
    assert found is not None and found.reason is RescheduleReason.OVERDUE
