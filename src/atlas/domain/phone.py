"""What an iPhone sends, read into Atlas's own terms (docs/domain/phone.md).

The format is the same whoever sends it: a Shortcut today, an Atlas iPhone app later. Everything
here is pure: text and pieces in, nights, figures, and app minutes out.
"""

import math
import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta, tzinfo
from enum import StrEnum

from atlas.domain.enums import SleepStage
from atlas.domain.instants import as_utc, interval_minutes, local_date
from atlas.domain.sleep import SleepStageSpan

FORMAT_VERSION = 1
NIGHT_GAP = timedelta(hours=2)
"""Pieces of sleep further apart than this belong to different sleeps (a night and a nap)."""
LONGEST_PIECE = timedelta(hours=24)
MINUTES_IN_DAY = 24 * 60


class SleepPieceKind(StrEnum):
    """Apple's names for a piece of sleep. `asleep` is sleep without a known stage."""

    AWAKE = "awake"
    REM = "rem"
    CORE = "core"
    DEEP = "deep"
    ASLEEP = "asleep"
    IN_BED = "in_bed"


STAGES = {
    SleepPieceKind.AWAKE: SleepStage.AWAKE,
    SleepPieceKind.REM: SleepStage.REM,
    SleepPieceKind.CORE: SleepStage.LIGHT,
    SleepPieceKind.DEEP: SleepStage.DEEP,
}
"""Apple's "core" sleep is Atlas's "light"."""
_SLEEPING_STAGES = (SleepStage.REM, SleepStage.LIGHT, SleepStage.DEEP)


class HealthKind(StrEnum):
    """A daily figure Atlas keeps from Apple Health."""

    STEPS = "steps"
    RESTING_HEART_RATE = "resting_heart_rate"
    HEART_RATE_VARIABILITY = "heart_rate_variability"
    WEIGHT = "weight"


HEALTH_UNITS = {
    HealthKind.STEPS: "count",
    HealthKind.RESTING_HEART_RATE: "bpm",
    HealthKind.HEART_RATE_VARIABILITY: "ms",
    HealthKind.WEIGHT: "kg",
}
_UNIT_FACTORS = {
    HealthKind.STEPS: {"count": 1.0, "steps": 1.0},
    HealthKind.RESTING_HEART_RATE: {"bpm": 1.0, "count/min": 1.0},
    HealthKind.HEART_RATE_VARIABILITY: {"ms": 1.0, "s": 1000.0},
    HealthKind.WEIGHT: {"kg": 1.0, "g": 0.001, "lb": 0.45359237, "st": 6.35029318},
}


@dataclass(frozen=True, slots=True)
class SleepPiece:
    kind: SleepPieceKind
    started_at: datetime
    ended_at: datetime
    device: str = ""


@dataclass(frozen=True, slots=True)
class Night:
    """One sleep as Atlas stores it. No `stages` means only the interval is known."""

    started_at: datetime
    ended_at: datetime
    stages: tuple[SleepStageSpan, ...]
    device: str = ""
    asleep: bool = True
    """False when the phone only knew you were in bed."""


@dataclass(frozen=True, slots=True)
class AppMinutes:
    name: str
    minutes: float


def _words(text: str) -> str:
    return re.sub(r"[\s_-]+", "_", text.strip().lower())


_PIECE_NAMES = {
    **{kind.value: kind for kind in SleepPieceKind},
    "asleep_core": SleepPieceKind.CORE,
    "asleep_rem": SleepPieceKind.REM,
    "asleep_deep": SleepPieceKind.DEEP,
    "asleep_unspecified": SleepPieceKind.ASLEEP,
    "unspecified": SleepPieceKind.ASLEEP,
    "inbed": SleepPieceKind.IN_BED,
}


def parse_piece_kind(text: str) -> SleepPieceKind:
    kind = _PIECE_NAMES.get(_words(text))
    if kind is None:
        raise ValueError(f"unknown sleep stage {text!r}")
    return kind


def parse_instant(text: str, timezone: tzinfo) -> datetime:
    """An ISO 8601 time as UTC. Without an offset it is local to `timezone`."""
    compact = re.sub(r"\s+([+-]\d{2}:?\d{2})$", r"\1", text.strip())
    try:
        value = datetime.fromisoformat(compact)
    except ValueError as exc:
        raise ValueError(f"{text!r} is not a date and time") from exc
    return as_utc(value if value.tzinfo is not None else value.replace(tzinfo=timezone))


def parse_day(text: str, timezone: tzinfo) -> date:
    """A local day, given as a day or as any moment in it."""
    try:
        return date.fromisoformat(text.strip())
    except ValueError:
        return local_date(parse_instant(text, timezone), timezone)


def check_interval(started_at: datetime, ended_at: datetime, now: datetime) -> None:
    if ended_at <= started_at:
        raise ValueError("it ends before it starts")
    if ended_at - started_at > LONGEST_PIECE:
        raise ValueError("it is longer than a day")
    if ended_at > now + timedelta(days=1):
        raise ValueError("it is in the future")


def health_value(kind: HealthKind, value: float, unit: str | None) -> float:
    """`value` in the unit Atlas keeps for `kind`."""
    factors = _UNIT_FACTORS[kind]
    factor = factors.get((unit or HEALTH_UNITS[kind]).strip().lower())
    if factor is None:
        raise ValueError(f"unknown unit {unit!r} for {kind.value}")
    if not math.isfinite(value) or value < 0 or (value == 0 and kind is not HealthKind.STEPS):
        raise ValueError(f"{value} is not a possible value for {kind.value}")
    return value * factor


# --- Sleep -----------------------------------------------------------------------------------


def build_nights(pieces: Iterable[SleepPiece]) -> list[Night]:
    """The sleeps in `pieces`, oldest first. Each device's pieces are joined on their own; where
    two devices saw the same sleep, the one that knows more about it is kept."""
    by_device: dict[str, list[SleepPiece]] = {}
    for piece in pieces:
        by_device.setdefault(piece.device, []).append(piece)
    candidates = [_night(cluster) for device in by_device.values() for cluster in _clusters(device)]
    kept: list[Night] = []
    for night in sorted(candidates, key=_detail, reverse=True):
        if not any(_overlap(night, other) for other in kept):
            kept.append(night)
    return sorted(kept, key=lambda night: night.started_at)


def _clusters(pieces: Sequence[SleepPiece]) -> list[list[SleepPiece]]:
    clusters: list[list[SleepPiece]] = []
    end: datetime | None = None
    for piece in sorted(pieces, key=lambda piece: (piece.started_at, piece.ended_at)):
        if end is None or piece.started_at - end > NIGHT_GAP:
            clusters.append([])
            end = piece.ended_at
        clusters[-1].append(piece)
        end = max(end, piece.ended_at)
    return clusters


def _night(cluster: Sequence[SleepPiece]) -> Night:
    device = cluster[0].device
    known = [piece for piece in cluster if piece.kind in STAGES]
    if any(STAGES[piece.kind] in _SLEEPING_STAGES for piece in known):
        stages = _without_overlaps(
            SleepStageSpan(STAGES[piece.kind], piece.started_at, piece.ended_at) for piece in known
        )
        return Night(stages[0].started_at, stages[-1].ended_at, stages, device)
    asleep = [piece for piece in cluster if piece.kind is SleepPieceKind.ASLEEP]
    spans = asleep or cluster
    return Night(
        min(piece.started_at for piece in spans),
        max(piece.ended_at for piece in spans),
        (),
        device,
        asleep=bool(asleep),
    )


def _without_overlaps(spans: Iterable[SleepStageSpan]) -> tuple[SleepStageSpan, ...]:
    """In order, each span starting no earlier than the one before it ended."""
    result: list[SleepStageSpan] = []
    for span in sorted(spans, key=lambda span: (span.started_at, span.ended_at)):
        start = max(span.started_at, result[-1].ended_at) if result else span.started_at
        if span.ended_at > start:
            result.append(replace(span, started_at=start))
    return tuple(result)


def _overlap(one: Night, other: Night) -> bool:
    return one.started_at < other.ended_at and other.started_at < one.ended_at


def _detail(night: Night) -> tuple[bool, bool, float]:
    minutes = (
        sum(
            interval_minutes(span.started_at, span.ended_at)
            for span in night.stages
            if span.stage in _SLEEPING_STAGES
        )
        if night.stages
        else interval_minutes(night.started_at, night.ended_at)
    )
    return (bool(night.stages), night.asleep, minutes)


def same_sleep(one: Night, other: Night) -> bool:
    return (
        one.started_at - other.ended_at <= NIGHT_GAP
        and other.started_at - one.ended_at <= NIGHT_GAP
        if one.device == other.device
        else _overlap(one, other)
    )


def merge_nights(stored: Night, arrived: Night) -> Night:
    """The night to keep when `arrived` is the same sleep as `stored`.

    A delivery may hold only part of a night (its first day starts at midnight, or the watch had
    not finished sending), so what it doesn't cover stays as stored. Between two devices, or a
    night with stages and one without, the one that knows more wins."""
    if stored.device != arrived.device or bool(stored.stages) != bool(arrived.stages):
        return arrived if _detail(arrived) >= _detail(stored) else stored
    start = min(stored.started_at, arrived.started_at)
    end = max(stored.ended_at, arrived.ended_at)
    if not arrived.stages:
        return replace(arrived, started_at=start, ended_at=end)
    outside = [
        piece
        for span in stored.stages
        for piece in (
            replace(span, ended_at=min(span.ended_at, arrived.started_at)),
            replace(span, started_at=max(span.started_at, arrived.ended_at)),
        )
        if piece.ended_at > piece.started_at
    ]
    return replace(
        arrived,
        started_at=start,
        ended_at=end,
        stages=_without_overlaps([*outside, *arrived.stages]),
    )


# --- Screen Time -----------------------------------------------------------------------------

_LINE = re.compile(r"^(?P<name>.*\S)\s*\((?P<time>[^()]*)\)$")
_DURATION = re.compile(
    r"^(?:(?P<h>\d+)\s*(?:h|hr|hrs|hours?|ore|ora))?\s*"
    r"(?:(?P<m>\d+)\s*(?:m|min|mins|minutes?|minuti|minuto))?\s*"
    r"(?:(?P<s>\d+)\s*(?:s|sec|secs|seconds?|secondi|secondo))?$",
    re.IGNORECASE,
)
_WEBSITE = re.compile(r"^[a-z0-9-]+(\.[a-z0-9-]+)+$")


def parse_duration(text: str) -> float:
    """Minutes in "1h 5m", "54m", or "30s"."""
    match = _DURATION.match(text.strip())
    if match is None or not any(match.groupdict().values()):
        raise ValueError(f"{text!r} is not a length of time")
    hours, minutes, seconds = (int(match[part] or 0) for part in ("h", "m", "s"))
    return hours * 60 + minutes + seconds / 60


def parse_screen_line(line: str) -> AppMinutes:
    """A line of the Shortcuts action "Get App & Website Activity", such as "YouTube (54m)"."""
    match = _LINE.match(line.strip())
    if match is None:
        raise ValueError(f"{line.strip()!r} is not an app and its time")
    return AppMinutes(match["name"], parse_duration(match["time"]))


def is_website(name: str) -> bool:
    """A site such as "example.com": its time is already inside the browser's."""
    return _WEBSITE.match(name) is not None


def total_by_app(apps: Iterable[AppMinutes]) -> list[AppMinutes]:
    """Each app once, longest first, without websites and unused apps."""
    names: dict[str, str] = {}
    minutes: dict[str, float] = {}
    for app in apps:
        name = app.name.strip()
        if not name:
            raise ValueError("an app has no name")
        if not math.isfinite(app.minutes) or not 0 <= app.minutes <= MINUTES_IN_DAY:
            raise ValueError(f"{app.minutes} minutes of {name} don't fit in a day")
        if is_website(name) or app.minutes == 0:
            continue
        key = name.casefold()
        names.setdefault(key, name)
        minutes[key] = minutes.get(key, 0.0) + app.minutes
    return sorted(
        (AppMinutes(names[key], value) for key, value in minutes.items()),
        key=lambda app: -app.minutes,
    )
