"""Challenge calculations. Pure: no database, no clock.

A challenge counts habits and running totals over a fixed window of days, from `starts_on` to
`ends_on`. Each habit and each total is one part with its own completion (done ÷ target, capped
at 100 %); the challenge's completion is the average of its parts. Reaching a tier's threshold
earns that tier. The tier is given once the last day is over; while the challenge runs it shows
the tier reached so far and the pace.

A challenge is due every day of its window: habit freezes do not apply to it (owner,
2026-12-15). A freeze-aware option may come later.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta

from atlas.domain.enums import ChallengeState, ChallengeTier
from atlas.domain.habits import (
    Clock,
    DayStatus,
    HabitFacts,
    Pace,
    period_target,
    periods,
)

TIERS = tuple(ChallengeTier)
BADGES = ("flame", "sunrise", "moon", "book", "run", "mountain", "bolt", "leaf", "target", "star")
# Rounding guard when comparing an average of fractions with a whole-number threshold.
_EPSILON = 1e-9


@dataclass(frozen=True, slots=True)
class Part:
    """One habit or total of a challenge: how much is done, the target, and how much a steady
    pace would have done by now."""

    done: float
    target: float
    expected: float

    @property
    def completion(self) -> float | None:
        return None if self.target <= 0 else min(self.done / self.target, 1.0)

    @property
    def expected_completion(self) -> float | None:
        return None if self.target <= 0 else min(self.expected / self.target, 1.0)


@dataclass(frozen=True, slots=True)
class HabitPart:
    part: Part
    waiting: bool
    """A day in the window is still waiting for data (a data habit's yesterday)."""


def check_tiers(thresholds: Sequence[int]) -> tuple[int, ...]:
    """Thresholds in percent, one per tier from Bronze up: 1 to 5 of them, whole numbers from 1
    to 100, strictly ascending. Raises ValueError otherwise."""
    values = tuple(thresholds)
    if not 1 <= len(values) <= len(TIERS):
        raise ValueError(f"a challenge needs 1 to {len(TIERS)} tiers")
    for value in values:
        if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= 100:
            raise ValueError("each tier is a whole percentage from 1 to 100")
    if any(later <= earlier for earlier, later in zip(values, values[1:], strict=False)):
        raise ValueError("tiers go up: each threshold is higher than the one before")
    return values


def check_window(starts_on: date, ends_on: date) -> None:
    if ends_on < starts_on:
        raise ValueError("a challenge ends on or after the day it starts")


def window_days(starts_on: date, ends_on: date) -> int:
    return (ends_on - starts_on).days + 1


def habit_part(facts: HabitFacts, starts_on: date, ends_on: date, clock: Clock) -> HabitPart:
    """A habit's part of a challenge: its Done days over its target within the window.

    The habit is judged by its own rules and marks, from the later of its first day and the
    start, with its freezes left out. A weekly or monthly period cut by the window asks for its
    share of N (`periods` already does this for a partial first period; the days after the end
    are treated as frozen so the last period is cut the same way).
    """
    first = max(facts.first_day, starts_on)
    if first > ends_on:
        return HabitPart(Part(0, 0, 0), waiting=False)
    after = ends_on + timedelta(days=1)
    window = HabitFacts(
        first_day=first,
        rules=facts.rules,
        marks=facts.marks,
        freezes=((after, after + timedelta(days=62)),),
        readings=facts.readings,
    )
    results = periods(window, ends_on, clock)
    target = period_target(results, date.min, date.max, clock.today)
    waiting = any(
        day.status is DayStatus.WAITING
        for result in results
        for day in result.days
        if starts_on <= day.day <= ends_on
    )
    if target is None:
        return HabitPart(Part(0, 0, 0), waiting)
    return HabitPart(Part(target.done, target.target, target.expected), waiting)


def total_part(value: float, target: float, starts_on: date, ends_on: date, today: date) -> Part:
    """A running total's part: its value so far against its target. A steady pace expects the
    target's share of the days gone by (the days before today)."""
    length = window_days(starts_on, ends_on)
    gone = min(max((today - starts_on).days, 0), length)
    return Part(value, target, target * gone / length)


def completion(parts: Sequence[Part]) -> float | None:
    """The average of the parts' completions; parts that ask nothing are left out."""
    shares = [part.completion for part in parts if part.completion is not None]
    return None if not shares else sum(shares) / len(shares)


def expected_completion(parts: Sequence[Part]) -> float | None:
    shares = [part.expected_completion for part in parts if part.expected_completion is not None]
    return None if not shares else sum(shares) / len(shares)


def tier_reached(share: float | None, thresholds: Sequence[int]) -> int | None:
    """The index of the highest tier whose threshold the share reaches, or None."""
    if share is None:
        return None
    reached = None
    for index, threshold in enumerate(thresholds):
        if share * 100 + _EPSILON >= threshold:
            reached = index
    return reached


def next_tier(share: float | None, thresholds: Sequence[int]) -> int | None:
    """The index of the lowest tier not reached yet, or None when every tier is reached."""
    reached = tier_reached(share, thresholds)
    following = 0 if reached is None else reached + 1
    return following if following < len(thresholds) else None


def pace(share: float | None, expected: float | None) -> Pace | None:
    """Kept once everything is done; On track when at or above a steady pace; else Behind. A
    challenge never reads Missed: no state says it can no longer be won (owner, 2026-12-15)."""
    if share is None or expected is None:
        return None
    if share + _EPSILON >= 1:
        return Pace.KEPT
    return Pace.ON_TRACK if share + _EPSILON >= expected else Pace.BEHIND


def challenge_state(
    starts_on: date, ends_on: date, today: date, *, abandoned: bool, waiting: bool
) -> ChallengeState:
    """Upcoming before the first day; Running through the last day; then Waiting while a data
    habit's last days still wait for data; then Finished. Abandoned wins over all."""
    if abandoned:
        return ChallengeState.ABANDONED
    if today < starts_on:
        return ChallengeState.UPCOMING
    if today <= ends_on:
        return ChallengeState.RUNNING
    return ChallengeState.WAITING if waiting else ChallengeState.FINISHED


def days_left(ends_on: date, today: date) -> int:
    """Days still to play, today included."""
    return max((ends_on - today).days + 1, 0)


def day_number(starts_on: date, ends_on: date, today: date) -> int:
    """Which day of the challenge today is (1 on the first day), within the window."""
    return min(max((today - starts_on).days + 1, 0), window_days(starts_on, ends_on))
