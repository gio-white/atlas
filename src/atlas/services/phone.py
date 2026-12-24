"""Data your iPhone sends: its key, its deliveries, and the past from a Health export
(docs/domain/phone.md). A delivery is the same document whoever sends it and however it arrives."""

import hashlib
import hmac
import json
import secrets
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta, tzinfo
from typing import Any, BinaryIO

from sqlmodel import Session, col, func, select

from atlas.db.models import (
    Entry,
    HealthDay,
    HealthWorkout,
    Metric,
    PhoneDelivery,
    PhoneKey,
    ScreenApp,
    ScreenCategory,
    ScreenDevice,
    ScreenSession,
    SleepSession,
    SleepSessionStage,
)
from atlas.domain.enums import ScreenJudgment, SleepStage, Source
from atlas.domain.instants import as_utc, as_utc_or_none, day_bounds, local_date
from atlas.domain.phone import (
    FORMAT_VERSION,
    HEALTH_UNITS,
    NIGHT_GAP,
    AppMinutes,
    HealthKind,
    Night,
    SleepPiece,
    build_nights,
    check_interval,
    health_value,
    merge_nights,
    parse_day,
    parse_instant,
    parse_piece_kind,
    parse_screen_line,
    same_sleep,
    total_by_app,
)
from atlas.domain.sleep import SleepStageSpan
from atlas.services.errors import NotFoundError, ValidationError
from atlas.services.health import Figure, Workout, store_figures, store_workouts
from atlas.services.phone_history import activity_name, read_history
from atlas.services.screen import add_screen_app
from atlas.services.slugs import slug_from_name
from atlas.settings import load_settings

KEY_PREFIX = "atlas_"
DELIVERIES_KEPT = 30
PROBLEMS_KEPT = 20
PHONE_KEEPS_DAYS = 28
"""How long an iPhone keeps Screen Time day by day."""
UNSORTED_SLUG = "not-sorted-yet"
UNSORTED_NAME = "Not sorted yet"
DEFAULT_DEVICE = "iPhone"
_SECTIONS = {"format", "sender", "sleep", "days", "workouts", "screen"}


@dataclass(frozen=True, slots=True)
class PhoneKeyView:
    id: int
    name: str
    created_at: datetime
    last_used_at: datetime | None


@dataclass(frozen=True, slots=True)
class NewPhoneKey:
    id: int
    name: str
    key: str
    """The secret itself: shown once, never stored."""


@dataclass(frozen=True, slots=True)
class DeliveryView:
    received_at: datetime
    sender: str
    counts: dict[str, int]
    problems: list[str]


@dataclass(frozen=True, slots=True)
class FigureView:
    kind: HealthKind
    unit: str
    days: int
    latest_day: date
    latest_value: float


@dataclass(frozen=True, slots=True)
class PhoneStatus:
    keys: list[PhoneKeyView]
    last_delivery: DeliveryView | None
    nights: int
    screen_days: int
    workouts: int
    figures: list[FigureView]
    other_nights: int
    """Nights that came from somewhere else, such as the sample data."""
    other_screen_sessions: int


@dataclass(frozen=True, slots=True)
class HistoryResult:
    saved: bool
    counts: dict[str, int]
    first_day: date | None
    last_day: date | None
    skipped: int


@dataclass(frozen=True, slots=True)
class ScreenDay:
    day: date
    device: str
    apps: list[AppMinutes]


@dataclass(slots=True)
class Delivery:
    sender: str = "iPhone"
    pieces: list[SleepPiece] = field(default_factory=list)
    figures: list[Figure] = field(default_factory=list)
    workouts: list[Workout] = field(default_factory=list)
    screen: list[ScreenDay] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)


# --- The key ---------------------------------------------------------------------------------


def _hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def create_phone_key(session: Session, name: str) -> NewPhoneKey:
    name = name.strip()
    if not name:
        raise ValidationError("name must be a non-empty string")
    key = KEY_PREFIX + secrets.token_urlsafe(32)
    row = PhoneKey(name=name, key_hash=_hash(key))
    session.add(row)
    session.commit()
    session.refresh(row)
    return NewPhoneKey(id=row.id, name=row.name, key=key)


def delete_phone_key(session: Session, key_id: int) -> None:
    row = session.get(PhoneKey, key_id)
    if row is None:
        raise NotFoundError("phone_key", key_id)
    session.delete(row)
    session.commit()


def use_phone_key(session: Session, key: str) -> bool:
    """Whether `key` is one of yours. Notes when it was last used."""
    given = _hash(key)
    match = None
    for row in session.exec(select(PhoneKey)).all():
        if hmac.compare_digest(row.key_hash, given):
            match = row
    if match is None:
        return False
    match.last_used_at = datetime.now(UTC)
    session.add(match)
    session.commit()
    return True


# --- A delivery ------------------------------------------------------------------------------


def receive_delivery(session: Session, body: bytes) -> DeliveryView:
    """Store what a delivery brings. A record that can't be read is left out and named in
    `problems`; the rest is kept. Sending the same thing twice changes nothing."""
    delivery = read_delivery(body)
    counts = _store(session, delivery)
    row = PhoneDelivery(
        sender=delivery.sender, counts=counts, problems=_shortened(delivery.problems)
    )
    session.add(row)
    session.flush()
    old = session.exec(
        select(PhoneDelivery).order_by(col(PhoneDelivery.id).desc()).offset(DELIVERIES_KEPT)
    ).all()
    for entry in old:
        session.delete(entry)
    session.commit()
    session.refresh(row)
    return _delivery_view(row)


def _shortened(problems: list[str]) -> list[str]:
    if len(problems) <= PROBLEMS_KEPT:
        return problems
    return [*problems[:PROBLEMS_KEPT], f"and {len(problems) - PROBLEMS_KEPT} more"]


def read_delivery(body: bytes, *, now: datetime | None = None) -> Delivery:
    try:
        # A Shortcut puts Apple's lines into the text as they are, so line breaks are allowed there.
        raw = json.loads(body, strict=False)
    except ValueError as exc:
        raise ValidationError("the delivery is not JSON") from exc
    if not isinstance(raw, dict):
        raise ValidationError("the delivery must be a JSON object")
    if raw.get("format") != FORMAT_VERSION:
        raise ValidationError(f'the delivery needs "format": {FORMAT_VERSION}')
    reader = _Reader(load_settings().timezone, now or datetime.now(UTC))
    delivery = Delivery()
    if isinstance(raw.get("sender"), str) and raw["sender"].strip():
        delivery.sender = raw["sender"].strip()[:60]
    for name in sorted(raw.keys() - _SECTIONS):
        delivery.problems.append(f"{name}: Atlas doesn't know this section")
    for section, read, found in (
        ("sleep", reader.piece, delivery.pieces),
        ("days", reader.figure, delivery.figures),
        ("workouts", reader.workout, delivery.workouts),
        ("screen", reader.screen_day, delivery.screen),
    ):
        items = raw.get(section) or []
        if not isinstance(items, list):
            delivery.problems.append(f"{section}: it must be a list")
            continue
        for number, item in enumerate(items, start=1):
            try:
                if not isinstance(item, dict):
                    raise ValueError("it must be an object")
                found.append(read(item))
            except ValueError as exc:
                delivery.problems.append(f"{section} {number}: {exc}")
    return delivery


@dataclass(frozen=True, slots=True)
class _Reader:
    """Reads one record of each section. Anything wrong with it is a `ValueError`."""

    timezone: tzinfo
    now: datetime

    def piece(self, item: dict[str, Any]) -> SleepPiece:
        started, ended = self._interval(item)
        return SleepPiece(
            parse_piece_kind(_text(item, "stage")), started, ended, _optional_text(item, "device")
        )

    def figure(self, item: dict[str, Any]) -> Figure:
        name = _text(item, "kind")
        try:
            kind = HealthKind(name)
        except ValueError as exc:
            raise ValueError(f"unknown kind {name!r}") from exc
        unit = _optional_text(item, "unit") or None
        return Figure(kind, self._day(item), health_value(kind, _number(item, "value"), unit))

    def workout(self, item: dict[str, Any]) -> Workout:
        started, ended = self._interval(item)
        return Workout(
            activity_name(_text(item, "activity")),
            started,
            ended,
            _optional_number(item, "energy_kcal"),
            _optional_number(item, "distance_km"),
        )

    def screen_day(self, item: dict[str, Any]) -> ScreenDay:
        """The day's apps, as `apps` or as the `lines` Apple's own Shortcuts action writes."""
        lines = _optional_text(item, "lines")
        if lines:
            apps = [parse_screen_line(line) for line in lines.splitlines() if line.strip()]
        else:
            listed = item.get("apps")
            if not isinstance(listed, list) or not all(isinstance(app, dict) for app in listed):
                raise ValueError("it needs a list of apps")
            apps = [AppMinutes(_text(app, "name"), _number(app, "minutes")) for app in listed]
        apps = total_by_app(apps)
        if not apps:
            raise ValueError("it has no app with any time, so the day was left as it was")
        return ScreenDay(self._day(item), _optional_text(item, "device") or DEFAULT_DEVICE, apps)

    def _interval(self, item: dict[str, Any]) -> tuple[datetime, datetime]:
        started = parse_instant(_text(item, "start"), self.timezone)
        ended = parse_instant(_text(item, "end"), self.timezone)
        check_interval(started, ended, self.now)
        return started, ended

    def _day(self, item: dict[str, Any]) -> date:
        day = parse_day(_text(item, "day"), self.timezone)
        # A day of grace: the phone may be a time zone ahead of Atlas.
        if day > local_date(self.now, self.timezone) + timedelta(days=1):
            raise ValueError("it is in the future")
        return day


def _text(item: dict[str, Any], key: str) -> str:
    value = item.get(key)
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{key!r} is missing")
    return value.strip()


def _optional_text(item: dict[str, Any], key: str) -> str:
    value = item.get(key)
    return value.strip() if isinstance(value, str) else ""


def _number(item: dict[str, Any], key: str) -> float:
    """A number, or one written as text: Shortcuts often sends "8123"."""
    value = item.get(key)
    if isinstance(value, bool) or not isinstance(value, int | float | str):
        raise ValueError(f"{key!r} is missing")
    try:
        number = float(value)
    except (ValueError, OverflowError) as exc:
        raise ValueError(f"{key!r} is not a number: {value!r}") from exc
    if not -1e9 < number < 1e9:
        raise ValueError(f"{key!r} is not a possible number")
    return number


def _optional_number(item: dict[str, Any], key: str) -> float | None:
    if item.get(key) in (None, ""):
        return None
    number = _number(item, key)
    if number < 0:
        raise ValueError(f"{key!r} is below zero")
    return number


# --- Storing ---------------------------------------------------------------------------------


def _store(session: Session, delivery: Delivery) -> dict[str, int]:
    """Store everything in `delivery` and count what is new or changed. Does not commit."""
    return {
        "nights": _store_nights(session, build_nights(delivery.pieces)),
        "figures": store_figures(session, delivery.figures),
        "workouts": store_workouts(session, delivery.workouts),
        "screen_days": _store_screen(session, delivery.screen),
    }


def _store_nights(session: Session, nights: list[Night]) -> int:
    if not nights:
        return 0
    timezone = load_settings().timezone
    stored = _phone_nights(
        session,
        min(night.started_at for night in nights) - NIGHT_GAP,
        max(night.ended_at for night in nights) + NIGHT_GAP,
    )
    changed = 0
    position = 0
    for arrived in nights:
        # Both lists are in time order: what ended well before this night can't match later ones.
        while (
            position < len(stored) and stored[position][1].ended_at < arrived.started_at - NIGHT_GAP
        ):
            position += 1
        matches = []
        for index in range(position, len(stored)):
            row, night = stored[index]
            if night.started_at > arrived.ended_at + NIGHT_GAP:
                break
            if same_sleep(night, arrived):
                matches.append(index)
        result = arrived
        for index in matches:
            result = merge_nights(stored[index][1], result)
        if len(matches) == 1 and _same_facts(stored[matches[0]][1], result):
            continue
        for index in reversed(matches[1:]):
            _delete_night(session, stored.pop(index)[0])
        if matches:
            row = stored[matches[0]][0]
            _delete_stages(session, row)
        else:
            row = SleepSession(
                started_at=result.started_at,
                ended_at=result.ended_at,
                occurred_on=local_date(result.ended_at, timezone),
                source=Source.PHONE,
            )
        row.started_at = result.started_at
        row.ended_at = result.ended_at
        row.occurred_on = local_date(result.ended_at, timezone)
        row.device = result.device or None
        row.created_at = datetime.now(UTC)
        session.add(row)
        session.flush()
        session.add_all(
            SleepSessionStage(
                session_id=row.id,
                stage=span.stage,
                started_at=span.started_at,
                ended_at=span.ended_at,
            )
            for span in result.stages
        )
        if matches:
            stored[matches[0]] = (row, result)
        else:
            stored.append((row, result))
            stored.sort(key=lambda pair: pair[1].started_at)
        changed += 1
    return changed


def _phone_nights(
    session: Session, start: datetime, end: datetime
) -> list[tuple[SleepSession, Night]]:
    rows = session.exec(
        select(SleepSession)
        .where(
            SleepSession.source == Source.PHONE,
            col(SleepSession.ended_at) >= start.replace(tzinfo=None),
            col(SleepSession.started_at) <= end.replace(tzinfo=None),
        )
        .order_by(SleepSession.started_at)
    ).all()
    wanted = {row.id for row in rows}
    stages: dict[int, list[SleepStageSpan]] = {}
    if rows:
        spans = session.exec(
            select(SleepSessionStage)
            .where(
                col(SleepSessionStage.session_id) >= min(wanted),
                col(SleepSessionStage.session_id) <= max(wanted),
            )
            .order_by(SleepSessionStage.started_at)
        ).all()
        for span in spans:
            stages.setdefault(span.session_id, []).append(
                SleepStageSpan(
                    SleepStage(span.stage), as_utc(span.started_at), as_utc(span.ended_at)
                )
            )
    return [
        (
            row,
            Night(
                as_utc(row.started_at),
                as_utc(row.ended_at),
                tuple(stages.get(row.id, [])),
                row.device or "",
            ),
        )
        for row in rows
    ]


def _same_facts(one: Night, other: Night) -> bool:
    return (one.started_at, one.ended_at, one.stages, one.device) == (
        other.started_at,
        other.ended_at,
        other.stages,
        other.device,
    )


def _delete_stages(session: Session, row: SleepSession) -> None:
    for stage in session.exec(
        select(SleepSessionStage).where(SleepSessionStage.session_id == row.id)
    ).all():
        session.delete(stage)
    session.flush()


def _delete_night(session: Session, row: SleepSession) -> None:
    _delete_stages(session, row)
    session.delete(row)
    session.flush()


def _store_screen(session: Session, days: list[ScreenDay]) -> int:
    """Each day's totals replace what the phone sent for that day before: today's grow, and an
    app that is no longer listed goes. Unknown apps join the category "Not sorted yet"."""
    if not days:
        return 0
    apps = _AppBook(session)
    by_device: dict[str, dict[date, list[AppMinutes]]] = {}
    for item in days:
        by_device.setdefault(item.device, {})[item.day] = item.apps
    changed = 0
    for name, by_day in by_device.items():
        device = _device(session, name)
        rows: dict[date, dict[int, ScreenSession]] = {}
        for row in session.exec(
            select(ScreenSession).where(
                ScreenSession.source == Source.PHONE,
                ScreenSession.device_id == device.id,
                col(ScreenSession.occurred_on) >= min(by_day),
                col(ScreenSession.occurred_on) <= max(by_day),
            )
        ).all():
            rows.setdefault(row.occurred_on, {})[row.app_id] = row
        for day, listed in by_day.items():
            wanted: dict[int, tuple[ScreenApp, float]] = {}
            for app_minutes in listed:
                app = apps.find(app_minutes.name)
                _, before = wanted.get(app.id, (app, 0.0))
                wanted[app.id] = (app, before + app_minutes.minutes)
            changed += _store_screen_day(session, device, day, wanted, rows.get(day, {}))
        _move_complete_through(session, device, set(by_day))
    return changed


def _store_screen_day(
    session: Session,
    device: ScreenDevice,
    day: date,
    wanted: dict[int, tuple[ScreenApp, float]],
    stored: dict[int, ScreenSession],
) -> int:
    changed = False
    for app_id, row in stored.items():
        if app_id not in wanted:
            _delete_screen_row(session, row)
            changed = True
    for app_id, (app, minutes) in wanted.items():
        row = stored.get(app_id)
        if row is not None and row.minutes == minutes:
            continue
        changed = True
        now = datetime.now(UTC)
        entry = session.get(Entry, row.entry_id) if row is not None and row.entry_id else None
        entry = entry or Entry(metric_id=app.metric_id, occurred_on=day, source=Source.PHONE)
        entry.value_num = minutes
        entry.created_at = now
        session.add(entry)
        session.flush()
        row = row or ScreenSession(
            app_id=app_id,
            device_id=device.id,
            minutes=minutes,
            occurred_on=day,
            source=Source.PHONE,
        )
        row.minutes = minutes
        row.entry_id = entry.id
        row.created_at = now
        session.add(row)
    return int(changed)


def _delete_screen_row(session: Session, row: ScreenSession) -> None:
    entry = session.get(Entry, row.entry_id) if row.entry_id is not None else None
    session.delete(row)
    session.flush()
    if entry is not None:
        session.delete(entry)


class _AppBook:
    """Your apps by name, adding the ones Atlas hasn't seen."""

    def __init__(self, session: Session) -> None:
        self.session = session
        rows = session.exec(select(ScreenApp)).all()
        self.by_name = {row.name.casefold(): row for row in rows}
        self.by_slug = {row.slug: row for row in rows}

    def find(self, name: str) -> ScreenApp:
        slug = self._slug(name)
        app = self.by_name.get(name.casefold()) or self.by_slug.get(slug)
        if app is None:
            app = add_screen_app(self.session, self._free_slug(slug), name, self._unsorted())
            self.by_slug[app.slug] = app
        self.by_name[name.casefold()] = app
        return app

    @staticmethod
    def _slug(name: str) -> str:
        try:
            return slug_from_name(name)
        except ValidationError:  # A name with no Latin letters, such as "微信".
            return f"app-{hashlib.sha256(name.encode()).hexdigest()[:8]}"

    def _free_slug(self, slug: str) -> str:
        """An app shares its slug with its metric, so one of your metrics may already have it."""
        candidate, number = slug, 1
        while self.session.exec(select(Metric).where(Metric.slug == candidate)).first():
            number += 1
            candidate = f"{slug}-{number}"
        return candidate

    def _unsorted(self) -> ScreenCategory:
        category = self.session.exec(
            select(ScreenCategory).where(ScreenCategory.slug == UNSORTED_SLUG)
        ).first()
        if category is None:
            category = ScreenCategory(
                slug=UNSORTED_SLUG, name=UNSORTED_NAME, judgment=ScreenJudgment.NEUTRAL
            )
            self.session.add(category)
            self.session.flush()
        return category


def _device(session: Session, name: str) -> ScreenDevice:
    devices = session.exec(select(ScreenDevice)).all()
    slug = _AppBook._slug(name)
    for device in devices:
        if device.name.casefold() == name.casefold() or device.slug == slug:
            device.archived_at = None
            session.add(device)
            return device
    device = ScreenDevice(slug=slug, name=name)
    session.add(device)
    session.flush()
    return device


def _move_complete_through(session: Session, device: ScreenDevice, days: set[date]) -> None:
    """Move "complete up to" over the finished days that follow on from it without a gap, so a
    missing day is never taken for a day without screen time. A gap the phone can no longer
    fill (it forgets after four weeks) is stepped over."""
    timezone = load_settings().timezone
    now = datetime.now(UTC)
    current = as_utc_or_none(device.complete_through)
    day = min(days) if current is None else local_date(current, timezone)
    if day not in days and current is not None:
        if now - current < timedelta(days=PHONE_KEEPS_DAYS):
            return
        day = min(days)
    while day in days and day_bounds(day, timezone)[1] <= now:
        day += timedelta(days=1)
    through = day_bounds(day, timezone)[0]
    if day - timedelta(days=1) in days and (current is None or through > current):
        device.complete_through = through
        session.add(device)


# --- The past --------------------------------------------------------------------------------


def import_health_history(session: Session, file: BinaryIO, *, save: bool) -> HistoryResult:
    """Read a Health export. Without `save` it only says what would be new: everything is stored
    and then rolled back, so the preview can't differ from the real thing."""
    history = read_history(file)
    nights = build_nights(history.pieces)
    timezone = load_settings().timezone
    days = [
        *(local_date(night.ended_at, timezone) for night in nights),
        *(figure.day for figure in history.figures),
        *(local_date(workout.started_at, timezone) for workout in history.workouts),
    ]
    counts = {
        "nights": _store_nights(session, nights),
        # What the phone sent itself is better than what is added up from the file.
        "figures": store_figures(session, history.figures, overwrite=False),
        "workouts": store_workouts(session, history.workouts),
    }
    if save:
        session.commit()
    else:
        session.rollback()
    return HistoryResult(
        saved=save,
        counts=counts,
        first_day=min(days, default=None),
        last_day=max(days, default=None),
        skipped=history.skipped,
    )


# --- Settings --------------------------------------------------------------------------------


def _delivery_view(row: PhoneDelivery) -> DeliveryView:
    return DeliveryView(as_utc(row.received_at), row.sender, row.counts, row.problems)


def phone_status(session: Session) -> PhoneStatus:
    last = session.exec(select(PhoneDelivery).order_by(col(PhoneDelivery.id).desc())).first()

    def count(statement: Any) -> int:
        return session.exec(statement).one()

    return PhoneStatus(
        keys=[
            PhoneKeyView(row.id, row.name, as_utc(row.created_at), as_utc_or_none(row.last_used_at))
            for row in session.exec(select(PhoneKey).order_by(PhoneKey.id)).all()
        ],
        last_delivery=None if last is None else _delivery_view(last),
        nights=count(
            select(func.count())
            .select_from(SleepSession)
            .where(SleepSession.source == Source.PHONE)
        ),
        screen_days=count(
            select(func.count(func.distinct(ScreenSession.occurred_on))).where(
                ScreenSession.source == Source.PHONE
            )
        ),
        workouts=count(select(func.count()).select_from(HealthWorkout)),
        figures=list(_figure_views(session)),
        other_nights=count(
            select(func.count())
            .select_from(SleepSession)
            .where(SleepSession.source != Source.PHONE)
        ),
        other_screen_sessions=count(
            select(func.count())
            .select_from(ScreenSession)
            .where(ScreenSession.source != Source.PHONE)
        ),
    )


def _figure_views(session: Session) -> Iterable[FigureView]:
    for kind in HealthKind:
        latest = session.exec(
            select(HealthDay).where(HealthDay.kind == kind).order_by(col(HealthDay.day).desc())
        ).first()
        if latest is None:
            continue
        days = session.exec(
            select(func.count()).select_from(HealthDay).where(HealthDay.kind == kind)
        ).one()
        yield FigureView(kind, HEALTH_UNITS[kind], days, latest.day, latest.value)


def delete_other_data(session: Session) -> None:
    """Delete the nights and app sessions that didn't come from your iPhone (the sample data),
    and set aside the devices they leave empty, which would otherwise keep screen-time habits
    waiting for data that never comes."""
    for night in session.exec(
        select(SleepSession).where(SleepSession.source != Source.PHONE)
    ).all():
        _delete_night(session, night)
    for row in session.exec(
        select(ScreenSession).where(ScreenSession.source != Source.PHONE)
    ).all():
        _delete_screen_row(session, row)
    session.flush()
    used = set(session.exec(select(ScreenSession.device_id).distinct()).all())
    for device in session.exec(
        select(ScreenDevice).where(col(ScreenDevice.archived_at).is_(None))
    ).all():
        if device.id not in used:
            device.archived_at = datetime.now(UTC)
            device.complete_through = None
            session.add(device)
    session.commit()
