"""Your past from the Health app: its "Export All Health Data" file, read once.

The file is a zip holding one XML document that can pass a gigabyte, so it is read as a stream and
nothing but the totals and the sleep pieces is held in memory.
"""

import zipfile
from collections import defaultdict
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from typing import IO, BinaryIO
from xml.etree import ElementTree

from atlas.domain.phone import (
    HealthKind,
    SleepPiece,
    check_interval,
    health_value,
    parse_instant,
    parse_piece_kind,
)
from atlas.services.errors import ValidationError
from atlas.services.health import Figure, Workout
from atlas.settings import load_settings

_SLEEP = "HKCategoryTypeIdentifierSleepAnalysis"
_SLEEP_VALUE = "HKCategoryValueSleepAnalysis"
_FIGURES = {
    "HKQuantityTypeIdentifierStepCount": HealthKind.STEPS,
    "HKQuantityTypeIdentifierRestingHeartRate": HealthKind.RESTING_HEART_RATE,
    "HKQuantityTypeIdentifierHeartRateVariabilitySDNN": HealthKind.HEART_RATE_VARIABILITY,
    "HKQuantityTypeIdentifierBodyMass": HealthKind.WEIGHT,
}
_ENERGY = "HKQuantityTypeIdentifierActiveEnergyBurned"
_DISTANCE = "HKQuantityTypeIdentifierDistance"
_ENERGY_FACTORS = {"kcal": 1.0, "Cal": 1.0, "kJ": 1 / 4.184}
_DISTANCE_FACTORS = {"km": 1.0, "mi": 1.609344, "m": 0.001}
NOT_HEALTH_EXPORT = "This isn't a Health export. Choose the zip file the Health app made."


@dataclass(slots=True)
class HealthHistory:
    pieces: list[SleepPiece] = field(default_factory=list)
    figures: list[Figure] = field(default_factory=list)
    workouts: list[Workout] = field(default_factory=list)
    skipped: int = 0
    """Records Atlas wanted but could not read."""


def read_history(file: BinaryIO) -> HealthHistory:
    try:
        with zipfile.ZipFile(file) as archive, _health_document(archive) as document:
            return _read_document(document)
    except (zipfile.BadZipFile, ElementTree.ParseError, EOFError) as exc:
        raise ValidationError(NOT_HEALTH_EXPORT) from exc


def _health_document(archive: zipfile.ZipFile) -> IO[bytes]:
    """The export's name depends on the phone's language, so it is found by its first element
    (a second XML file, for doctors, sits beside it)."""
    names = [info for info in archive.infolist() if info.filename.lower().endswith(".xml")]
    for info in sorted(names, key=lambda info: -info.file_size):
        with archive.open(info) as document:
            _, root = next(ElementTree.iterparse(document, events=("start",)))
            if root.tag == "HealthData":
                return archive.open(info)
    raise ValidationError(NOT_HEALTH_EXPORT)


def _top_level(document: IO[bytes]) -> Iterator[ElementTree.Element]:
    """Each finished child of the root, dropped from memory once the caller is done with it."""
    depth = 0
    root: ElementTree.Element | None = None
    for event, element in ElementTree.iterparse(document, events=("start", "end")):
        if event == "start":
            root = element if root is None else root
            depth += 1
            continue
        depth -= 1
        if depth == 1 and root is not None:
            yield element
            root.clear()


def _read_document(document: IO[bytes]) -> HealthHistory:
    timezone = load_settings().timezone
    now = datetime.now(UTC)
    history = HealthHistory()
    steps: dict[date, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    readings: dict[tuple[HealthKind, date], list[tuple[str, float]]] = defaultdict(list)
    for element in _top_level(document):
        kind = element.get("type")
        try:
            if element.tag == "Record" and kind == _SLEEP:
                started = parse_instant(element.get("startDate", ""), timezone)
                ended = parse_instant(element.get("endDate", ""), timezone)
                check_interval(started, ended, now)
                name = _split_words(element.get("value", "").removeprefix(_SLEEP_VALUE))
                history.pieces.append(
                    SleepPiece(
                        parse_piece_kind(name), started, ended, element.get("sourceName", "")
                    )
                )
            elif element.tag == "Record" and kind in _FIGURES:
                figure = _FIGURES[kind]
                moment = element.get("startDate", "")
                # The file writes the phone's local time, so its first ten letters are the day.
                day = date.fromisoformat(moment[:10])
                value = health_value(figure, float(element.get("value", "")), element.get("unit"))
                if figure is HealthKind.STEPS:
                    steps[day][element.get("sourceName", "")] += value
                else:
                    readings[figure, day].append((moment, value))
            elif element.tag == "Workout":
                history.workouts.append(_workout(element, timezone, now))
        except ValueError:
            history.skipped += 1
    # The watch and the phone both count the same walk, so a day takes the higher of the two.
    history.figures = [
        Figure(HealthKind.STEPS, day, max(by_source.values())) for day, by_source in steps.items()
    ]
    for (figure, day), found in readings.items():
        values = [value for _, value in found]
        value = max(found)[1] if figure is HealthKind.WEIGHT else sum(values) / len(values)
        history.figures.append(Figure(figure, day, value))
    return history


def _workout(element: ElementTree.Element, timezone, now: datetime) -> Workout:
    started = parse_instant(element.get("startDate", ""), timezone)
    ended = parse_instant(element.get("endDate", ""), timezone)
    check_interval(started, ended, now)
    energy = _amount(
        element.get("totalEnergyBurned"), element.get("totalEnergyBurnedUnit"), _ENERGY_FACTORS
    )
    distance = _amount(
        element.get("totalDistance"), element.get("totalDistanceUnit"), _DISTANCE_FACTORS
    )
    for part in element.iter("WorkoutStatistics"):
        kind = part.get("type", "")
        if kind == _ENERGY:
            energy = _amount(part.get("sum"), part.get("unit"), _ENERGY_FACTORS)
        elif kind.startswith(_DISTANCE):
            distance = _amount(part.get("sum"), part.get("unit"), _DISTANCE_FACTORS)
    return Workout(
        activity_name(element.get("workoutActivityType", "")), started, ended, energy, distance
    )


def activity_name(text: str) -> str:
    """Apple's code for an activity in words: `HKWorkoutActivityTypeCoreTraining` is
    "Core training". A name already in words only gets its capital."""
    words = _split_words(text.strip().removeprefix("HKWorkoutActivityType"))
    if not words:
        raise ValueError("a workout has no activity")
    return words[0].upper() + words[1:].lower()


def _split_words(text: str) -> str:
    """ "AsleepCore" as "Asleep Core"; words already apart and "REM" stay as they are."""
    return "".join(
        f" {letter}" if index and letter.isupper() and text[index - 1].islower() else letter
        for index, letter in enumerate(text)
    )


def _amount(value: str | None, unit: str | None, factors: dict[str, float]) -> float | None:
    if value is None or unit not in factors:
        return None
    return float(value) * factors[unit] or None
