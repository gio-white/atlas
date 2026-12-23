from collections.abc import Sequence
from dataclasses import replace
from datetime import date, datetime, timedelta

from sqlmodel import Session, col, func, select

from atlas.db.models import SleepSession, SleepSessionStage
from atlas.domain import (
    SLEEP_WINDOW_DAYS,
    NightReading,
    NightSession,
    SleepSessionView,
    SleepStage,
    SleepStageSpan,
    SleepWeekMath,
    Source,
    night_readings,
    resolve_sleep_session,
    sleep_week_math,
)
from atlas.domain.instants import as_utc
from atlas.services.clock import resolve_today
from atlas.services.errors import ValidationError
from atlas.services.lookups import require_sleep_session
from atlas.settings import load_settings

SLEEP_VIEW_MAX_DAYS = 366
_SESSION_ORDER = (col(SleepSession.started_at), col(SleepSession.id))


def log_sleep_session(
    session: Session,
    *,
    started_at: datetime,
    ended_at: datetime,
    stages: Sequence[SleepStageSpan] = (),
    note: str | None = None,
    source: Source = Source.CLI,
) -> SleepSession:
    try:
        resolved = resolve_sleep_session(
            started_at=started_at,
            ended_at=ended_at,
            stages=stages,
            timezone=load_settings().timezone,
        )
    except ValueError as exc:
        raise ValidationError(str(exc)) from exc
    row = SleepSession(
        started_at=resolved.started_at,
        ended_at=resolved.ended_at,
        occurred_on=resolved.occurred_on,
        note=note,
        source=source,
    )
    session.add(row)
    session.flush()
    for span in resolved.stages:
        session.add(
            SleepSessionStage(
                session_id=row.id,
                stage=span.stage,
                started_at=span.started_at,
                ended_at=span.ended_at,
            )
        )
    session.commit()
    session.refresh(row)
    return row


def get_sleep_session(session: Session, session_id: int) -> SleepSession:
    return require_sleep_session(session, session_id)


def list_sleep_sessions(
    session: Session,
    *,
    occurred_on: date | None = None,
) -> list[SleepSession]:
    statement = select(SleepSession).order_by(*_SESSION_ORDER)
    if occurred_on is not None:
        statement = statement.where(SleepSession.occurred_on == occurred_on)
    return list(session.exec(statement).all())


def sleep_stages(session: Session, session_id: int | None) -> list[SleepSessionStage]:
    statement = (
        select(SleepSessionStage)
        .where(SleepSessionStage.session_id == session_id)
        .order_by(SleepSessionStage.started_at)
    )
    return list(session.exec(statement).all())


def sleep_stages_by_session(
    session: Session, rows: Sequence[SleepSession]
) -> dict[int | None, list[SleepSessionStage]]:
    """`sleep_stages` for a whole list, in one read."""
    found: dict[int | None, list[SleepSessionStage]] = {row.id: [] for row in rows}
    statement = (
        select(SleepSessionStage)
        .where(col(SleepSessionStage.session_id).in_(found))
        .order_by(col(SleepSessionStage.started_at))
    )
    for stage in session.exec(statement).all():
        found[stage.session_id].append(stage)
    return found


def delete_sleep_session(session: Session, session_id: int) -> None:
    row = require_sleep_session(session, session_id)
    for stage in sleep_stages(session, row.id):
        session.delete(stage)
    session.flush()
    session.delete(row)
    session.commit()


def sleep_view(
    session: Session,
    *,
    as_of: date | None = None,
    days: int = SLEEP_WINDOW_DAYS,
) -> SleepWeekMath:
    as_of = resolve_today(as_of)
    if not 1 <= days <= SLEEP_VIEW_MAX_DAYS:
        raise ValidationError(f"days must be between 1 and {SLEEP_VIEW_MAX_DAYS}")
    return _week_math(session, as_of, days)


def sleep_night_readings(
    session: Session, start: date, end: date, *, asleep: bool = True
) -> dict[date, NightReading]:
    """Each day's night from `start` to `end`: the night you woke up from that day, the longest
    when there are several (`sleep_week_math`), reduced to what data habits read. Habits read
    every night since their first day, so this skips the stage breakdown and the averages the
    sleep page needs. Without `asleep` it leaves out the time asleep too, and never reads a
    stage: bed and wake times come from the night alone."""
    if end < start:
        return {}
    in_window = (col(SleepSession.occurred_on) >= start, col(SleepSession.occurred_on) <= end)
    rows = session.exec(
        select(
            SleepSession.id,
            SleepSession.started_at,
            SleepSession.ended_at,
            SleepSession.occurred_on,
        )
        .where(*in_window)
        .order_by(*_SESSION_ORDER)
    ).all()
    stages: dict[int | None, list[tuple[SleepStage, datetime, datetime]]] = {}
    if rows and asleep:
        statement = (
            select(
                SleepSessionStage.session_id,
                SleepSessionStage.stage,
                SleepSessionStage.started_at,
                SleepSessionStage.ended_at,
            )
            .join(SleepSession, col(SleepSession.id) == col(SleepSessionStage.session_id))
            .where(*in_window)
            .order_by(col(SleepSessionStage.started_at))
        )
        for session_id, stage, started_at, ended_at in session.exec(statement).all():
            stages.setdefault(session_id, []).append((stage, started_at, ended_at))
    sessions = [
        NightSession(
            started_at=started_at,
            ended_at=ended_at,
            occurred_on=occurred_on,
            stages=tuple(stages.get(row_id, ())),
        )
        for row_id, started_at, ended_at, occurred_on in rows
    ]
    readings = night_readings(sessions, load_settings().timezone)
    if asleep:
        return readings
    return {day: replace(night, asleep_minutes=None) for day, night in readings.items()}


def _week_math(session: Session, as_of: date, days: int) -> SleepWeekMath:
    """`sleep_week_math` over only the window's sessions: a night belongs to its
    `occurred_on`, so older or newer ones cannot change it. `last_recorded_at` still spans
    every session, as the domain defines it."""
    start = as_of - timedelta(days=days - 1)
    math = sleep_week_math(
        _session_views(session, start, as_of), as_of, load_settings().timezone, days=days
    )
    latest = session.exec(select(func.max(col(SleepSession.created_at)))).one()
    return replace(math, last_recorded_at=None if latest is None else as_utc(latest))


def _session_views(session: Session, start: date, end: date) -> list[SleepSessionView]:
    # Plain rows, not ORM objects: a year of nights is thousands of stages, and data habits read
    # every night since a habit's first day.
    in_window = (col(SleepSession.occurred_on) >= start, col(SleepSession.occurred_on) <= end)
    rows = session.exec(
        select(
            SleepSession.id,
            SleepSession.started_at,
            SleepSession.ended_at,
            SleepSession.occurred_on,
            SleepSession.note,
            SleepSession.created_at,
        )
        .where(*in_window)
        .order_by(*_SESSION_ORDER)
    ).all()
    stages_by_session: dict[int | None, list[SleepStageSpan]] = {}
    if rows:
        statement = (
            select(
                SleepSessionStage.session_id,
                SleepSessionStage.stage,
                SleepSessionStage.started_at,
                SleepSessionStage.ended_at,
            )
            .join(SleepSession, col(SleepSession.id) == col(SleepSessionStage.session_id))
            .where(*in_window)
            .order_by(col(SleepSessionStage.started_at))
        )
        for session_id, stage, started_at, ended_at in session.exec(statement).all():
            stages_by_session.setdefault(session_id, []).append(
                SleepStageSpan(
                    stage=SleepStage(stage),
                    started_at=as_utc(started_at),
                    ended_at=as_utc(ended_at),
                )
            )
    return [
        SleepSessionView(
            id=row_id,
            started_at=as_utc(started_at),
            ended_at=as_utc(ended_at),
            occurred_on=occurred_on,
            stages=tuple(stages_by_session.get(row_id, [])),
            note=note,
            created_at=as_utc(created_at),
        )
        for row_id, started_at, ended_at, occurred_on, note, created_at in rows
    ]
