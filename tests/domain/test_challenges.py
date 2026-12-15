"""Challenge calculations: parts, completion, tiers, pace, and state."""

from datetime import date

import pytest

from atlas.domain import ChallengeState, HabitFrequency, HabitMarkResult
from atlas.domain.challenge_catalog import CATALOG, catalog_entry
from atlas.domain.challenges import (
    BADGES,
    Part,
    challenge_state,
    check_tiers,
    completion,
    day_number,
    days_left,
    expected_completion,
    habit_part,
    next_tier,
    pace,
    tier_reached,
    total_part,
)
from atlas.domain.habits import Clock, HabitFacts, Pace, RuleSpec

MON = date(2026, 11, 2)
SUN = date(2026, 11, 8)


def _daily(first_day=MON, marks=(), freezes=()):
    return HabitFacts(
        first_day=first_day,
        rules=(RuleSpec(starts_on=first_day, frequency=HabitFrequency.EVERY_DAY),),
        marks={day: HabitMarkResult.DONE for day in marks},
        freezes=freezes,
    )


def test_daily_habit_counts_done_days_in_the_window():
    facts = _daily(marks=[date(2026, 11, d) for d in (2, 3, 4, 6)])
    counted = habit_part(facts, MON, SUN, Clock(date(2026, 11, 9)))
    assert counted.part == Part(4, 7, 7)
    assert counted.part.completion == pytest.approx(4 / 7)


def test_days_before_the_window_do_not_count():
    facts = _daily(first_day=date(2026, 10, 1), marks=[date(2026, 10, 30), date(2026, 11, 2)])
    counted = habit_part(facts, MON, SUN, Clock(date(2026, 11, 9)))
    assert (counted.part.done, counted.part.target) == (1, 7)


def test_freezes_do_not_apply_to_a_challenge():
    facts = _daily(marks=[MON], freezes=((date(2026, 11, 3), date(2026, 11, 8)),))
    counted = habit_part(facts, MON, SUN, Clock(date(2026, 11, 9)))
    assert (counted.part.done, counted.part.target) == (1, 7)


def test_weekly_habit_cut_by_the_window_asks_its_share():
    facts = HabitFacts(
        first_day=date(2026, 10, 1),
        rules=(
            RuleSpec(starts_on=date(2026, 10, 1), frequency=HabitFrequency.TIMES_A_WEEK, times=3),
        ),
        marks={date(2026, 11, 3): HabitMarkResult.DONE},
    )
    # Thursday 5 to Wednesday 11: 4 days of one week (ceil 3×4/7 = 2) and 3 of the next (2).
    counted = habit_part(facts, date(2026, 11, 5), date(2026, 11, 11), Clock(date(2026, 11, 20)))
    assert (counted.part.done, counted.part.target) == (0, 4)


def test_expected_follows_a_steady_pace():
    facts = _daily(marks=[MON])
    counted = habit_part(facts, MON, SUN, Clock(date(2026, 11, 5)))
    assert counted.part.expected == 3
    assert counted.part.target == 7


def test_habit_starting_after_the_window_asks_nothing():
    facts = _daily(first_day=date(2026, 12, 1))
    assert habit_part(facts, MON, SUN, Clock(SUN)).part.target == 0


def test_total_part_expects_a_share_of_the_days_gone():
    part = total_part(300, 1200, MON, date(2026, 11, 15), date(2026, 11, 9))
    assert part.expected == pytest.approx(1200 * 7 / 14)
    assert part.completion == pytest.approx(0.25)
    assert total_part(2000, 1200, MON, SUN, SUN).completion == 1


def test_completion_is_the_average_of_the_parts():
    parts = [Part(7, 7, 7), Part(600, 1200, 600), Part(0, 0, 0)]
    assert completion(parts) == pytest.approx(0.75)
    assert expected_completion(parts) == pytest.approx(0.75)
    assert completion([Part(0, 0, 0)]) is None


@pytest.mark.parametrize(
    ("share", "reached", "following"),
    [(None, None, 0), (0.5, None, 0), (0.8, 0, 1), (0.95, 1, 2), (1.0, 2, None)],
)
def test_tiers(share, reached, following):
    assert tier_reached(share, (80, 90, 100)) == reached
    assert next_tier(share, (80, 90, 100)) == following


def test_tier_compares_an_exact_share_without_rounding_errors():
    assert tier_reached(0.7, (70,)) == 0
    assert tier_reached(completion([Part(6, 7, 0), Part(4, 7, 0)]), (71,)) == 0


@pytest.mark.parametrize(
    "tiers", [(), (90, 80), (80, 80), (0, 50), (50, 101), (1, 2, 3, 4, 5, 6), (50.5,)]
)
def test_bad_tiers_are_refused(tiers):
    with pytest.raises(ValueError):
        check_tiers(tiers)


def test_pace_never_reads_missed():
    assert pace(1.0, 0.5) is Pace.KEPT
    assert pace(0.5, 0.5) is Pace.ON_TRACK
    assert pace(0.0, 0.9) is Pace.BEHIND
    assert pace(None, None) is None


def test_state_and_days():
    def state(today, **flags):
        flags.setdefault("abandoned", False)
        flags.setdefault("waiting", False)
        return challenge_state(MON, SUN, today, **flags)

    assert state(date(2026, 11, 1)) is ChallengeState.UPCOMING
    assert state(SUN) is ChallengeState.RUNNING
    assert state(date(2026, 11, 9)) is ChallengeState.FINISHED
    assert state(date(2026, 11, 9), waiting=True) is ChallengeState.WAITING
    assert state(date(2026, 11, 4), abandoned=True) is ChallengeState.ABANDONED
    assert days_left(SUN, date(2026, 11, 6)) == 3
    assert days_left(SUN, date(2026, 11, 9)) == 0
    assert day_number(MON, SUN, date(2026, 11, 4)) == 3
    assert day_number(MON, SUN, date(2026, 10, 1)) == 0


def test_catalog_entries_are_well_formed():
    keys = [entry.key for entry in CATALOG]
    assert len(keys) == len(set(keys))
    for entry in CATALOG:
        assert check_tiers(entry.tiers) == entry.tiers
        assert entry.badge in BADGES
        assert entry.days > 0
        assert entry.habits or entry.totals
    assert catalog_entry("early-riser") is not None
    assert catalog_entry("nope") is None
