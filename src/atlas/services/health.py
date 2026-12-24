"""Daily figures and workouts from Apple Health: storing them, and carrying them in an export."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any

from sqlmodel import Session, col, select

from atlas.db.models import HealthDay, HealthWorkout
from atlas.domain.instants import as_utc, local_date
from atlas.domain.phone import HealthKind
from atlas.services.port_fields import iso_dt, parse_date, parse_datetime, require_field
from atlas.settings import load_settings


@dataclass(frozen=True, slots=True)
class Figure:
    kind: HealthKind
    day: date
    value: float


@dataclass(frozen=True, slots=True)
class Workout:
    activity: str
    started_at: datetime
    ended_at: datetime
    energy_kcal: float | None = None
    distance_km: float | None = None


def store_figures(session: Session, figures: Iterable[Figure], *, overwrite: bool = True) -> int:
    """Keep one value per kind and day, the newest to arrive unless `overwrite` is off. Returns
    how many are new or changed. Does not commit."""
    wanted = {(figure.kind, figure.day): figure.value for figure in figures}
    if not wanted:
        return 0
    days = [day for _, day in wanted]
    stored = {
        (row.kind, row.day): row
        for row in session.exec(
            select(HealthDay).where(
                col(HealthDay.day) >= min(days), col(HealthDay.day) <= max(days)
            )
        ).all()
    }
    now = datetime.now(UTC)
    changed = 0
    for (kind, day), value in wanted.items():
        row = stored.get((kind, day))
        if row is not None and (row.value == value or not overwrite):
            continue
        row = row or HealthDay(kind=kind, day=day, value=value)
        row.value = value
        row.updated_at = now
        session.add(row)
        changed += 1
    return changed


def store_workouts(session: Session, workouts: Iterable[Workout]) -> int:
    """Keep each workout once, known by its start and activity. Returns how many are new or
    changed. Does not commit."""
    wanted = {(as_utc(workout.started_at), workout.activity): workout for workout in workouts}
    if not wanted:
        return 0
    stored = {
        (as_utc(row.started_at), row.activity): row
        for row in session.exec(select(HealthWorkout)).all()
    }
    timezone = load_settings().timezone
    now = datetime.now(UTC)
    changed = 0
    for key, workout in wanted.items():
        row = stored.get(key)
        ended_at = as_utc(workout.ended_at)
        facts = (ended_at, workout.energy_kcal, workout.distance_km)
        if row is not None and facts == (
            as_utc(row.ended_at),
            row.energy_kcal,
            row.distance_km,
        ):
            continue
        row = row or HealthWorkout(
            activity=workout.activity,
            started_at=key[0],
            ended_at=ended_at,
            occurred_on=local_date(key[0], timezone),
        )
        row.ended_at, row.energy_kcal, row.distance_km = facts
        row.updated_at = now
        session.add(row)
        changed += 1
    return changed


def export_health(session: Session) -> dict[str, Any]:
    days = session.exec(select(HealthDay).order_by(HealthDay.day, HealthDay.kind)).all()
    workouts = session.exec(select(HealthWorkout).order_by(HealthWorkout.started_at)).all()
    return {
        "health_days": [
            {"kind": str(row.kind), "day": row.day.isoformat(), "value": row.value} for row in days
        ],
        "health_workouts": [
            {
                "activity": row.activity,
                "started_at": iso_dt(row.started_at),
                "ended_at": iso_dt(row.ended_at),
                "energy_kcal": row.energy_kcal,
                "distance_km": row.distance_km,
            }
            for row in workouts
        ],
    }


def import_health(session: Session, payload: dict[str, Any]) -> None:
    store_figures(
        session,
        [
            Figure(
                HealthKind(require_field(raw, "kind")),
                parse_date(require_field(raw, "day")),
                float(require_field(raw, "value")),
            )
            for raw in payload.get("health_days", [])
        ],
    )
    store_workouts(
        session,
        [
            Workout(
                require_field(raw, "activity"),
                parse_datetime(require_field(raw, "started_at")),
                parse_datetime(require_field(raw, "ended_at")),
                raw.get("energy_kcal"),
                raw.get("distance_km"),
            )
            for raw in payload.get("health_workouts", [])
        ],
    )
