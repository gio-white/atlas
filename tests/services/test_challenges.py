"""Challenges: joining from the catalog, your own, progress on read, locking, settling."""

from datetime import UTC, date, datetime

import pytest

from atlas.db.models import Habit
from atlas.domain import (
    ChallengeState,
    ChallengeTier,
    ChallengeTotalKind,
    HabitFrequency,
    HabitMarkResult,
)
from atlas.domain.habits import Pace
from atlas.domain.quests import QuestKind
from atlas.services import (
    RuleInput,
    create_habit,
    delete_habit,
    export_all,
    import_all,
    log_entry,
    set_habit_day,
)
from atlas.services.challenges import (
    NewHabit,
    TotalInput,
    abandon_challenge,
    challenge_catalog,
    challenges_view,
    create_challenge,
    delete_challenge,
    get_challenge,
    join_challenge,
    settle_challenges,
    update_challenge,
)
from atlas.services.errors import ConflictError, NotFoundError, ValidationError
from atlas.services.quests import create_container, create_task, delete_container
from atlas.services.time_blocks import complete_time_block, create_time_block

START = date(2026, 11, 2)
END = date(2026, 11, 8)


@pytest.fixture(autouse=True)
def utc(monkeypatch):
    monkeypatch.setenv("ATLAS_TZ", "UTC")


def _read(session, start=START):
    return create_habit(
        session, "Read", RuleInput(frequency=HabitFrequency.EVERY_DAY), first_day=start
    )


def _own(session, **fields):
    fields.setdefault("title", "Reading week")
    fields.setdefault("starts_on", START)
    fields.setdefault("ends_on", END)
    fields.setdefault("tiers", [50, 80, 100])
    return create_challenge(session, **fields)


def _tick(session, slug, *days):
    for day in days:
        set_habit_day(session, slug, day, HabitMarkResult.DONE)


def test_join_creates_the_entrys_habits_from_the_start(session):
    row = join_challenge(session, "read-every-day", starts_on=START, reward="A new book")
    assert (row.starts_on, row.ends_on, row.tiers) == (START, date(2026, 12, 1), [70, 80, 90, 100])
    view = get_challenge(session, row.id, as_of=START)
    assert view.author == "Atlas"
    assert view.reward == "A new book"
    (habit,) = view.habits
    assert (habit.name, habit.made_for_challenge) == ("Read 20 minutes", True)
    made = session.get(Habit, 1)
    assert made.first_day == START
    assert challenge_catalog(session, as_of=START)[2].joined == row.id


def test_join_counts_an_existing_habit_instead(session):
    _read(session)
    row = join_challenge(session, "read-every-day", starts_on=START, use_habits={"read": "read"})
    view = get_challenge(session, row.id, as_of=START)
    assert [(h.slug, h.made_for_challenge) for h in view.habits] == [("read", False)]
    assert len(session.exec(Habit.__table__.select()).all()) == 1


def test_join_gives_a_new_habit_a_free_slug(session):
    create_habit(session, "Workout", RuleInput(frequency=HabitFrequency.EVERY_DAY))
    row = join_challenge(session, "move-three-times", starts_on=START)
    assert get_challenge(session, row.id).habits[0].slug == "workout-2"


def test_join_refuses_unknown_entries_and_keys(session):
    with pytest.raises(NotFoundError):
        join_challenge(session, "nope")
    with pytest.raises(ValidationError):
        join_challenge(session, "read-every-day", use_habits={"run": "read"})


def test_progress_tier_and_result_after_the_last_day(session):
    _read(session)
    row = _own(session, habits=["read"])
    _tick(session, "read", START, date(2026, 11, 3), date(2026, 11, 4), date(2026, 11, 5))

    running = get_challenge(session, row.id, as_of=date(2026, 11, 5))
    assert running.state is ChallengeState.RUNNING
    assert running.completion == pytest.approx(4 / 7)
    assert running.tier is ChallengeTier.BRONZE
    assert running.next_tier.tier is ChallengeTier.SILVER
    assert running.pace is Pace.ON_TRACK
    assert (running.day, running.days_left) == (4, 4)

    last_day = get_challenge(session, row.id, as_of=END)
    assert last_day.state is ChallengeState.RUNNING

    over = get_challenge(session, row.id, as_of=date(2026, 11, 9))
    assert over.state is ChallengeState.FINISHED
    assert over.tier is ChallengeTier.BRONZE
    assert over.pace is None and over.next_tier is None


def test_no_tier_below_the_first_threshold(session):
    _read(session)
    row = _own(session, habits=["read"])
    _tick(session, "read", START)
    view = get_challenge(session, row.id, as_of=date(2026, 11, 9))
    assert view.state is ChallengeState.FINISHED
    assert view.tier is None


def test_metric_total_adds_up_entries_in_the_window(session):
    row = join_challenge(session, "thousand-pushups", starts_on=START)
    log_entry(session, "pushups", 400, occurred_on=START)
    log_entry(session, "pushups", 200, occurred_on=date(2026, 11, 3))
    log_entry(session, "pushups", 999, occurred_on=date(2026, 10, 31))
    view = get_challenge(session, row.id, as_of=date(2026, 11, 3))
    (total,) = view.totals
    assert (total.value, total.target, total.unit) == (600, 1000, "reps")
    assert view.completion == pytest.approx(0.6)
    assert view.tier is ChallengeTier.BRONZE


def test_session_total_counts_done_sessions_under_an_item(session):
    goal = create_container(session, QuestKind.GOAL, {"title": "Ship"})
    task = create_task(session, title="Write", parent_kind="goal", parent_id=goal.id)
    other = create_task(session, title="Elsewhere", standalone=True)
    for task_id in (task.id, other.id):
        block = create_time_block(
            session,
            task_id=task_id,
            start_at=datetime(2026, 11, 3, 9, tzinfo=UTC),
            end_at=datetime(2026, 11, 3, 11, tzinfo=UTC),
            now=datetime(2026, 11, 3, 8, tzinfo=UTC),
        )
        complete_time_block(session, block.id, now=datetime(2026, 11, 3, 11, tzinfo=UTC))
    row = _own(
        session,
        totals=[
            TotalInput(
                ChallengeTotalKind.SESSION_MINUTES, "Ship time", 600, item=(QuestKind.GOAL, goal.id)
            ),
            TotalInput(ChallengeTotalKind.SESSION_MINUTES, "All focus", 600),
        ],
    )
    totals = get_challenge(session, row.id, as_of=END).totals
    assert [(t.value, t.item.title if t.item else None) for t in totals] == [
        (120, "Ship"),
        (240, None),
    ]
    with pytest.raises(ConflictError):
        delete_container(session, QuestKind.GOAL, goal.id)


def test_own_challenge_needs_a_part_and_good_tiers(session):
    with pytest.raises(ValidationError):
        _own(session)
    with pytest.raises(ValidationError):
        _own(
            session,
            tiers=[90, 80],
            totals=[TotalInput(ChallengeTotalKind.SESSION_MINUTES, "x", 60)],
        )
    with pytest.raises(ValidationError):
        _own(
            session, badge="crown", totals=[TotalInput(ChallengeTotalKind.SESSION_MINUTES, "x", 60)]
        )


def test_own_challenge_makes_new_habits(session):
    row = _own(
        session,
        new_habits=[NewHabit("Stretch", RuleInput(frequency=HabitFrequency.EVERY_DAY))],
    )
    (habit,) = get_challenge(session, row.id).habits
    assert (habit.slug, habit.made_for_challenge) == ("stretch", True)


def test_started_challenge_locks_all_but_title_description_reward(session):
    _read(session)
    row = _own(session, habits=["read"])
    update_challenge(session, row.id, fields={"title": "Renamed", "reward": "Cake"}, today=START)
    with pytest.raises(ConflictError):
        update_challenge(session, row.id, fields={"tiers": [10]}, today=START)
    upcoming = _own(
        session, habits=["read"], starts_on=date(2026, 11, 20), ends_on=date(2026, 11, 22)
    )
    update_challenge(session, upcoming.id, fields={"tiers": [10, 20]}, today=START)
    assert session.get(type(upcoming), upcoming.id).tiers == [10, 20]


def test_joined_challenge_keeps_the_authors_tiers_and_moves_with_its_start(session):
    row = join_challenge(session, "screen-detox", starts_on=date(2026, 11, 20))
    with pytest.raises(ConflictError):
        update_challenge(session, row.id, fields={"tiers": [10]}, today=START)
    moved = update_challenge(session, row.id, fields={"starts_on": date(2026, 11, 23)}, today=START)
    assert (moved.starts_on, moved.ends_on) == (date(2026, 11, 23), date(2026, 11, 29))
    assert session.get(Habit, 1).first_day == date(2026, 11, 23)


def test_settling_archives_made_habits_once(session):
    row = join_challenge(session, "read-every-day", starts_on=START)
    assert settle_challenges(session, today=date(2026, 12, 1)) == 0
    assert settle_challenges(session, today=date(2026, 12, 2)) == 1
    habit = session.get(Habit, 1)
    assert habit.archived_at is not None
    habit.archived_at = None
    session.add(habit)
    session.commit()
    assert settle_challenges(session, today=date(2026, 12, 3)) == 0
    assert get_challenge(session, row.id, as_of=date(2026, 12, 2)).state is ChallengeState.FINISHED


def test_abandon(session):
    row = join_challenge(session, "read-every-day", starts_on=START)
    abandoned = abandon_challenge(session, row.id, today=date(2026, 11, 4))
    assert abandoned.abandoned_at is not None
    view = get_challenge(session, row.id, as_of=date(2026, 11, 4))
    assert view.state is ChallengeState.ABANDONED and view.tier is None
    assert session.get(Habit, 1).archived_at is not None
    with pytest.raises(ConflictError):
        abandon_challenge(session, row.id, today=date(2026, 11, 4))


def test_delete_keeps_habits_and_deleting_a_habit_drops_it_from_challenges(session):
    _read(session)
    row = _own(session, habits=["read"])
    delete_habit(session, "read")
    assert get_challenge(session, row.id).habits == []
    delete_challenge(session, row.id)
    with pytest.raises(NotFoundError):
        get_challenge(session, row.id)


def test_view_orders_running_upcoming_finished(session):
    _read(session, start=date(2026, 10, 1))
    old = _own(session, habits=["read"], starts_on=date(2026, 10, 1), ends_on=date(2026, 10, 7))
    soon = _own(session, habits=["read"], starts_on=date(2026, 11, 20), ends_on=date(2026, 11, 21))
    now = _own(session, habits=["read"])
    view = challenges_view(session, as_of=date(2026, 11, 4))
    assert [c.id for c in view.challenges] == [now.id, soon.id, old.id]


def test_export_and_import_keep_challenges(session):
    goal = create_container(session, QuestKind.GOAL, {"title": "Ship"})
    _read(session)
    _own(
        session,
        habits=["read"],
        reward="Cake",
        totals=[
            TotalInput(
                ChallengeTotalKind.SESSION_MINUTES, "Ship time", 60, item=(QuestKind.GOAL, goal.id)
            )
        ],
    )
    join_challenge(session, "thousand-pushups", starts_on=START)
    payload = export_all(session)
    assert [c["title"] for c in payload["challenges"]] == ["Reading week", "1,000 push-ups"]
    import_all(session, payload, replace=True)
    again = export_all(session)
    assert again["challenges"] == payload["challenges"]
