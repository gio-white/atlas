"""Capture: from what you said or typed to items filed in Atlas.

A capture is stored as it came in (a voice capture as its recording, turned into text by the
local speech server and then dropped), split into proposed items (by the local model when one is
set, else by the rules), and each item waits for you, except notes and habit ticks, which are
filed at once with an undo. Approving files an item through the same services the rest of
Atlas uses, so every quest, habit, and entry rule still applies.
"""

import contextlib
import functools
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta, tzinfo
from threading import Lock, Thread
from typing import Any

from sqlalchemy import or_
from sqlalchemy.orm import defer
from sqlmodel import Session, col, select

from atlas.db.models import (
    Ambition,
    Capture,
    CaptureItem,
    Chapter,
    Goal,
    Habit,
    Metric,
    Milestone,
    Note,
    SideQuest,
    Task,
)
from atlas.domain.capture import (
    AUTO_FILE_KINDS,
    PLACE_KINDS,
    TARGET_KINDS,
    CaptureRuleError,
    CaptureSource,
    CaptureStatus,
    Catalog,
    CatalogEntry,
    ItemKind,
    ItemState,
    PlaceKind,
    Proposal,
    check_place,
    check_transition,
    clean_transcript,
    needs_review,
    rule_proposals,
)
from atlas.domain.enums import (
    HabitCheck,
    HabitMarkResult,
    MetricOrigin,
    ParentKind,
    QuestStatus,
    Source,
    TaskPriority,
    TaskStatus,
)
from atlas.domain.instants import as_utc
from atlas.domain.quests import QuestKind
from atlas.domain.when import DEFAULT_BLOCK_MINUTES, block_end
from atlas.services.capture_model import CaptureModelError, Transport, ask_model, warm_model
from atlas.services.capture_speech import SpeechError, SpeechTransport, transcribe, warm_speech
from atlas.services.clock import resolve_today
from atlas.services.entries import log_entry
from atlas.services.errors import ConflictError, NotFoundError, ServiceError, ValidationError
from atlas.services.habits import (
    clear_habit_day,
    habit_rules,
    is_habit_day_done,
    rule_on,
    set_habit_day,
)
from atlas.services.lookups import require_habit
from atlas.services.notes import create_note, delete_note, link_id_for
from atlas.services.quests import create_container, create_task, update_task
from atlas.services.time_blocks import create_time_block
from atlas.settings import LocalModel, SpeechServer, load_settings

RULES_PARSER = "rules"
MAX_TEXT = 8000
MAX_AUDIO_BYTES = 20 * 1024 * 1024
"""About ten minutes of 16 kHz mono WAV, far longer than a capture."""
NO_SPEECH_SERVER = (
    "No speech server is set up (ATLAS_SPEECH_URL), so the recording is kept until there is one."
)

_RUN = Lock()
"""One capture is worked on at a time: two at once would only slow each other down and could
need twice the memory on a small laptop."""

_DECIDE = Lock()
"""One decision at a time, so pressing Approve twice quickly files an item once."""

_IN_PROGRESS = (CaptureStatus.TRANSCRIBING, CaptureStatus.PARSING)

_EDITABLE = (
    "kind",
    "title",
    "body",
    "due_on",
    "start_time",
    "end_time",
    "priority",
    "target",
    "value",
)


@dataclass(frozen=True)
class PlaceView:
    kind: PlaceKind
    key: str
    label: str
    score: float | None = None


@dataclass(frozen=True)
class ItemView:
    id: int
    capture_id: int
    position: int
    kind: ItemKind
    state: ItemState
    title: str
    body: str | None
    span: str | None
    when_words: str | None
    due_on: date | None
    start_time: time | None
    end_time: time | None
    priority: TaskPriority | None
    target: str | None
    target_label: str | None
    value: float | None
    place: PlaceView | None
    candidates: list[PlaceView]
    corrections: list[str]
    result_kind: str | None
    result_id: int | None
    decided_at: datetime | None


@dataclass(frozen=True)
class CaptureView:
    id: int
    source: CaptureSource
    status: CaptureStatus
    transcript_raw: str
    transcript_clean: str | None
    parser: str | None
    error: str | None
    occurred_on: date
    created_at: datetime
    needs_review: bool
    has_audio: bool = False
    audio_seconds: float | None = None
    language: str | None = None
    items: list[ItemView] = field(default_factory=list)


@dataclass(frozen=True)
class CaptureOptions:
    """What a capture needs from the environment. Tests pass their own."""

    model: LocalModel | None = None
    transport: Transport | None = None
    speech: SpeechServer | None = None
    speech_transport: SpeechTransport | None = None
    today: date | None = None
    tz: tzinfo | None = None


def options_from_settings() -> CaptureOptions:
    settings = load_settings()
    return CaptureOptions(model=settings.model, speech=settings.speech, tz=settings.timezone)


# --- capture lifecycle ----------------------------------------------------------------------


def create_capture(
    session: Session,
    text: str,
    *,
    source: CaptureSource = CaptureSource.TEXT,
    occurred_on: date | None = None,
    now: datetime | None = None,
) -> CaptureView:
    """Store what came in. It is split into items by `parse_capture`, usually right after."""
    raw = (text or "").strip()
    if not raw:
        raise ValidationError("say or type something to capture")
    if len(raw) > MAX_TEXT:
        raise ValidationError(f"a capture holds at most {MAX_TEXT} characters")
    now = now or datetime.now(UTC)
    row = Capture(
        source=CaptureSource(source),
        status=CaptureStatus.PARSING,
        transcript_raw=raw,
        occurred_on=occurred_on or resolve_today(None),
        created_at=now,
        updated_at=now,
    )
    session.add(row)
    session.commit()
    session.refresh(row)
    return capture_view(session, row)


def create_voice_capture(
    session: Session,
    audio: bytes,
    audio_type: str | None,
    *,
    seconds: float | None = None,
    occurred_on: date | None = None,
    now: datetime | None = None,
) -> CaptureView:
    """Store a recording. `transcribe_capture` turns it into text, usually right after; until
    then (or when the speech server is down) it waits in the Inbox as a recording."""
    if not audio:
        raise ValidationError("the recording is empty")
    if len(audio) > MAX_AUDIO_BYTES:
        raise ValidationError("a recording holds at most about ten minutes")
    kind = (audio_type or "").split(";")[0].strip().lower()
    if not kind.startswith("audio/"):
        raise ValidationError("a voice capture must be an audio file")
    now = now or datetime.now(UTC)
    row = Capture(
        source=CaptureSource.VOICE,
        status=CaptureStatus.RECORDED,
        transcript_raw="",
        audio_bytes=audio,
        audio_type=kind,
        audio_seconds=round(seconds, 1) if seconds is not None and seconds > 0 else None,
        occurred_on=occurred_on or resolve_today(None),
        created_at=now,
        updated_at=now,
    )
    session.add(row)
    session.commit()
    session.refresh(row)
    return capture_view(session, row)


def transcribe_capture(
    session: Session, capture_id: int, options: CaptureOptions | None = None
) -> CaptureView:
    """Turn a waiting recording into text and drop the audio. When the speech server is not
    set or not reachable, the recording stays, with the reason, to be converted later."""
    options = options or CaptureOptions()
    row = _require(session, capture_id)
    if CaptureStatus(row.status) is not CaptureStatus.RECORDED or row.audio_bytes is None:
        return capture_view(session, row)
    if options.speech is None:
        return _keep_recording(session, row, NO_SPEECH_SERVER)
    row.status = CaptureStatus.TRANSCRIBING
    row.error = None
    session.add(row)
    session.commit()
    try:
        heard = transcribe(
            options.speech,
            row.audio_bytes,
            row.audio_type or "audio/wav",
            transport=options.speech_transport,
        )
    except SpeechError as exc:
        if _moved_on(session, row, CaptureStatus.TRANSCRIBING):
            return capture_view(session, row)
        return _keep_recording(session, row, _kept_reason(exc))
    if _moved_on(session, row, CaptureStatus.TRANSCRIBING):
        return capture_view(session, row)
    row.transcript_raw = heard.text[:MAX_TEXT]
    row.language = heard.language
    row.audio_bytes = None
    row.audio_type = None
    row.status = CaptureStatus.PARSING
    row.error = None
    row.updated_at = datetime.now(UTC)
    session.add(row)
    session.commit()
    return capture_view(session, row)


def waiting_recordings(session: Session) -> list[int]:
    """Captures still holding a recording that was never turned into text, oldest first."""
    rows = session.exec(
        select(Capture.id)
        .where(Capture.status == CaptureStatus.RECORDED)
        .order_by(col(Capture.created_at), col(Capture.id))
    ).all()
    return [capture_id for capture_id in rows if capture_id is not None]


def get_recording(session: Session, capture_id: int) -> tuple[bytes, str]:
    row = _require(session, capture_id)
    if row.audio_bytes is None:
        raise NotFoundError("capture recording", capture_id)
    return row.audio_bytes, row.audio_type or "audio/wav"


def _kept_reason(exc: SpeechError) -> str:
    reason = str(exc)
    if reason.startswith("could not reach"):
        return (
            "The speech server isn't answering, so the recording is kept. Convert it once it runs."
        )
    return f"{reason[:1].upper()}{reason[1:]}, so the recording is kept."


def _keep_recording(session: Session, row: Capture, reason: str) -> CaptureView:
    row.status = CaptureStatus.RECORDED
    row.error = reason[:500]
    row.updated_at = datetime.now(UTC)
    session.add(row)
    session.commit()
    return capture_view(session, row)


def parse_capture(
    session: Session, capture_id: int, options: CaptureOptions | None = None
) -> CaptureView:
    """Split the capture into proposed items and file notes and habit ticks at once.

    Uses the local model when one is set and falls back to the rules when it fails, so a
    capture never stays stuck. Items you already decided are kept; undecided ones are replaced.
    """
    options = options or CaptureOptions()
    row = _require(session, capture_id)
    today = resolve_today(options.today)
    raw = row.transcript_raw
    cleaned = clean_transcript(row.transcript_raw) or row.transcript_raw
    catalog = build_catalog(session, today)
    proposals: list[Proposal] = []
    parser = RULES_PARSER
    if options.model is not None:
        try:
            answer = ask_model(options.model, cleaned, catalog, today, transport=options.transport)
            proposals = answer.proposals
            parser = f"{options.model.name} ({answer.seconds:.1f} s)"
        except CaptureModelError as exc:
            parser = f"{RULES_PARSER} ({exc})"
    if not proposals:
        proposals = rule_proposals(cleaned, catalog, today)
    if _moved_on(session, row, CaptureStatus.PARSING) or row.transcript_raw != raw:
        return capture_view(session, row)

    for old in _items(session, capture_id):
        if ItemState(old.state) is ItemState.PROPOSED:
            session.delete(old)
    session.flush()
    start = len(_items(session, capture_id))
    new_rows: list[CaptureItem] = []
    for offset, proposal in enumerate(proposals):
        item = _item_row(row, proposal, start + offset)
        session.add(item)
        new_rows.append(item)
    row.transcript_clean = cleaned
    row.parser = parser[:200]
    row.status = CaptureStatus.READY
    row.error = None
    row.updated_at = datetime.now(UTC)
    session.add(row)
    session.commit()

    for item, proposal in zip(new_rows, proposals, strict=True):
        if ItemKind(item.kind) in AUTO_FILE_KINDS and proposal.sure:
            try:
                _file(session, item, row, options)
            except (ServiceError, CaptureRuleError):
                session.rollback()
                continue
            item.state = ItemState.AUTO_FILED
            item.decided_at = datetime.now(UTC)
            session.add(item)
            session.commit()
    return capture_view(session, row)


def _moved_on(session: Session, row: Capture, expected: CaptureStatus) -> bool:
    """True when you discarded or replaced the capture while a model was working on it, so its
    answer no longer applies."""
    session.refresh(row, attribute_names=["status", "transcript_raw"])
    return CaptureStatus(row.status) is not expected


def fail_capture(session: Session, capture_id: int, reason: str) -> CaptureView:
    row = _require(session, capture_id)
    row.status = CaptureStatus.FAILED
    row.error = reason[:500]
    row.updated_at = datetime.now(UTC)
    session.add(row)
    session.commit()
    return capture_view(session, row)


def retry_capture(session: Session, capture_id: int, text: str | None = None) -> CaptureView:
    """Prepare a capture to be split again, with corrected text when you give it."""
    row = _require(session, capture_id)
    if text is not None:
        raw = text.strip()
        if not raw:
            raise ValidationError("say or type something to capture")
        if len(raw) > MAX_TEXT:
            raise ValidationError(f"a capture holds at most {MAX_TEXT} characters")
        row.transcript_raw = raw
        # Text you typed for a recording replaces it: nothing is left to turn into text.
        row.audio_bytes = None
        row.audio_type = None
    elif row.audio_bytes is not None and not row.transcript_raw:
        row.status = CaptureStatus.RECORDED
        row.error = None
        row.updated_at = datetime.now(UTC)
        session.add(row)
        session.commit()
        return capture_view(session, row)
    row.status = CaptureStatus.PARSING
    row.error = None
    row.updated_at = datetime.now(UTC)
    session.add(row)
    session.commit()
    return capture_view(session, row)


def discard_capture(session: Session, capture_id: int) -> CaptureView:
    """Discard every item still waiting, or a capture still waiting or being worked on (its
    recording goes with it). Filed items stay filed."""
    row = _require(session, capture_id)
    now = datetime.now(UTC)
    for item in _items(session, capture_id):
        if ItemState(item.state) is ItemState.PROPOSED:
            item.state = ItemState.DISCARDED
            item.decided_at = now
            session.add(item)
    if CaptureStatus(row.status) is not CaptureStatus.READY:
        # A recording you discard is dropped with it: nothing is left to turn into text.
        row.status = CaptureStatus.READY
        row.audio_bytes = None
        row.audio_type = None
        session.add(row)
    session.commit()
    return capture_view(session, row)


def list_captures(
    session: Session, *, open_only: bool = True, limit: int = 50
) -> list[CaptureView]:
    """Captures, newest first. `open_only` keeps those that still need you."""
    query = select(Capture).options(defer(col(Capture.audio_bytes)))
    if open_only:
        undecided = select(CaptureItem.capture_id).where(CaptureItem.state == ItemState.PROPOSED)
        query = query.where(
            or_(col(Capture.status) != CaptureStatus.READY, col(Capture.id).in_(undecided))
        )
    query = query.order_by(col(Capture.created_at).desc(), col(Capture.id).desc()).limit(limit)
    return [capture_view(session, row) for row in session.exec(query).all()]


def get_capture(session: Session, capture_id: int) -> CaptureView:
    # Asked for several times a second while a capture runs, so the recording stays unread.
    row = session.get(Capture, capture_id, options=[defer(col(Capture.audio_bytes))])
    if row is None:
        raise NotFoundError("capture", capture_id)
    return capture_view(session, row)


def _one_at_a_time[**P, R](decide: Callable[P, R]) -> Callable[P, R]:
    @functools.wraps(decide)
    def alone(*args: P.args, **kwargs: P.kwargs) -> R:
        with _DECIDE:
            return decide(*args, **kwargs)

    return alone


# --- items ----------------------------------------------------------------------------------


def update_item(session: Session, item_id: int, fields: Mapping[str, Any]) -> CaptureView:
    """Fix a proposed item before approving it. Each changed field is remembered as a
    correction, which is how accuracy is measured."""
    item = _require_item(session, item_id)
    _require_state(item, ItemState.PROPOSED, "edit")
    data = dict(fields)
    corrections = list(item.corrections or [])
    place_given = "place_kind" in data or "place_key" in data
    place_kind = data.pop("place_kind", None)
    place_key = data.pop("place_key", None)
    for key in _EDITABLE:
        if key not in data:
            continue
        value = data.pop(key)
        if key == "title":
            value = _title(value)
        if key == "kind":
            if value is None:
                raise ValidationError("an item needs a kind")
            value = ItemKind(value)
        if key == "priority" and value is not None:
            value = TaskPriority(value)
        if getattr(item, key) != value:
            setattr(item, key, value)
            if key not in corrections:
                corrections.append(key)
    if data:
        raise ValidationError(f"cannot update {', '.join(sorted(data))} on a capture item")
    kind = ItemKind(item.kind)
    if place_given:
        if (place_kind is None) != (place_key is None):
            raise ValidationError("place_kind and place_key go together")
        new_place = None if place_kind is None else PlaceKind(place_kind)
        _rule(lambda: check_place(kind, new_place))
        if (item.place_kind, item.place_key) != (new_place, place_key):
            item.place_kind = new_place
            item.place_key = None if place_key is None else str(place_key)
            if "place" not in corrections:
                corrections.append("place")
    elif item.place_kind is not None and PlaceKind(item.place_kind) not in PLACE_KINDS.get(
        kind, frozenset()
    ):
        item.place_kind = None
        item.place_key = None
    item.corrections = corrections
    session.add(item)
    session.commit()
    return capture_view(session, _require(session, item.capture_id))


@_one_at_a_time
def approve_item(
    session: Session, item_id: int, options: CaptureOptions | None = None
) -> CaptureView:
    item = _require_item(session, item_id)
    _require_state(item, ItemState.PROPOSED, "approve")
    capture = _require(session, item.capture_id)
    _file(session, item, capture, options or CaptureOptions())
    item.state = ItemState.APPROVED
    item.decided_at = datetime.now(UTC)
    session.add(item)
    session.commit()
    return capture_view(session, capture)


@_one_at_a_time
def approve_all(
    session: Session, capture_id: int, options: CaptureOptions | None = None
) -> CaptureView:
    """Approve every waiting item that can be filed. One that can't stays waiting."""
    options = options or CaptureOptions()
    capture = _require(session, capture_id)
    for item in _items(session, capture_id):
        if ItemState(item.state) is not ItemState.PROPOSED:
            continue
        try:
            _file(session, item, capture, options)
        except (ServiceError, CaptureRuleError):
            session.rollback()
            continue
        item.state = ItemState.APPROVED
        item.decided_at = datetime.now(UTC)
        session.add(item)
        session.commit()
    return capture_view(session, capture)


@_one_at_a_time
def discard_item(session: Session, item_id: int) -> CaptureView:
    item = _require_item(session, item_id)
    _rule(lambda: check_transition(ItemState(item.state), ItemState.DISCARDED))
    item.state = ItemState.DISCARDED
    item.decided_at = datetime.now(UTC)
    session.add(item)
    session.commit()
    return capture_view(session, _require(session, item.capture_id))


@_one_at_a_time
def undo_item(session: Session, item_id: int) -> CaptureView:
    """Back to waiting: unfile a note or habit tick that was filed at once, or bring back a
    discarded item."""
    item = _require_item(session, item_id)
    state = ItemState(item.state)
    _rule(lambda: check_transition(state, ItemState.PROPOSED))
    if state is ItemState.AUTO_FILED:
        _unfile(session, item)
    item.state = ItemState.PROPOSED
    item.result_kind = None
    item.result_id = None
    item.decided_at = None
    session.add(item)
    session.commit()
    return capture_view(session, _require(session, item.capture_id))


# --- what exists ----------------------------------------------------------------------------


def build_catalog(session: Session, today: date) -> Catalog:
    """What an item can go under or act on: active quest items, habits you tick, your own
    metrics, and open tasks."""
    places: list[CatalogEntry] = []
    for kind, model in (
        (PlaceKind.AMBITION, Ambition),
        (PlaceKind.GOAL, Goal),
        (PlaceKind.MILESTONE, Milestone),
        (PlaceKind.SIDE_QUEST, SideQuest),
    ):
        for row in session.exec(select(model).where(col(model.archived_at).is_(None))).all():
            if QuestStatus(row.status) is QuestStatus.ACTIVE:
                places.append(CatalogEntry(kind=kind, key=str(row.id), label=row.title))
    for chapter in session.exec(select(Chapter).where(col(Chapter.archived_at).is_(None))).all():
        places.append(
            CatalogEntry(kind=PlaceKind.CHAPTER, key=str(chapter.id), label=chapter.title)
        )
    habits: list[CatalogEntry] = []
    for habit in session.exec(select(Habit).where(col(Habit.archived_at).is_(None))).all():
        rules = habit_rules(session, habit)
        if rules and HabitCheck(rule_on(rules, max(today, habit.first_day)).check) is (
            HabitCheck.MANUAL
        ):
            habits.append(CatalogEntry(kind=PlaceKind.HABIT, key=habit.slug, label=habit.name))
    metrics = [
        CatalogEntry(kind="metric", key=metric.slug, label=metric.name)
        for metric in session.exec(
            select(Metric).where(
                col(Metric.archived_at).is_(None), Metric.origin == MetricOrigin.MANUAL
            )
        ).all()
    ]
    tasks = [
        CatalogEntry(kind=PlaceKind.TASK, key=str(task.id), label=task.title)
        for task in session.exec(
            select(Task).where(col(Task.archived_at).is_(None), Task.status != TaskStatus.COMPLETED)
        ).all()
    ]
    return Catalog(
        places=tuple(places), habits=tuple(habits), metrics=tuple(metrics), tasks=tuple(tasks)
    )


# --- filing ---------------------------------------------------------------------------------

_PARENT_OF_PLACE: dict[PlaceKind, ParentKind] = {
    PlaceKind.AMBITION: ParentKind.AMBITION,
    PlaceKind.GOAL: ParentKind.GOAL,
    PlaceKind.MILESTONE: ParentKind.MILESTONE,
    PlaceKind.CHAPTER: ParentKind.CHAPTER,
    PlaceKind.SIDE_QUEST: ParentKind.SIDE_QUEST,
}


def _file(session: Session, item: CaptureItem, capture: Capture, options: CaptureOptions) -> None:
    kind = ItemKind(item.kind)
    place = None if item.place_kind is None else PlaceKind(item.place_kind)
    _rule(lambda: check_place(kind, place))
    day = item.due_on or capture.occurred_on
    if kind is ItemKind.TASK:
        # Checked before the task is made: a session that cannot be planned would otherwise leave
        # the task behind, and approving again would make a second one.
        session_time = _session_time(item, day, options)
        parent_kind = None if place is None else _PARENT_OF_PLACE[place]
        parent_id = None if place is None else _int(item.place_key)
        task = create_task(
            session,
            title=item.title,
            description=item.body,
            parent_kind=parent_kind,
            parent_id=parent_id,
            priority=TaskPriority(item.priority or TaskPriority.NORMAL),
            due_on=item.due_on,
        )
        if session_time is not None:
            start_at, end_at = session_time
            create_time_block(session, task_id=task.id, start_at=start_at, end_at=end_at)
        _result(item, "task", task.id)
    elif kind is ItemKind.NOTE:
        link_id = None if place is None else link_id_for(session, place, item.place_key or "")
        note = create_note(
            session,
            item.body or item.title,
            occurred_on=capture.occurred_on,
            link_kind=place,
            link_id=link_id,
            capture_item_id=item.id,
        )
        _result(item, "note", note.id)
    elif kind is ItemKind.HABIT_TICK:
        slug = _need_target(item, "a habit tick needs a habit")
        had_tick = is_habit_day_done(session, slug, day)
        set_habit_day(session, slug, day, HabitMarkResult.DONE, today=options.today)
        item.due_on = day
        # Without an id, Undo leaves the tick: it was yours before the capture.
        _result(item, "habit", None if had_tick else require_habit(session, slug).id)
    elif kind is ItemKind.METRIC_VALUE:
        slug = _need_target(item, "a value needs a metric")
        if item.value is None:
            raise ValidationError("a value needs a number")
        entry = log_entry(session, slug, item.value, occurred_on=day, source=Source.API)
        item.due_on = day
        _result(item, "entry", entry.id)
    elif kind in (ItemKind.GOAL, ItemKind.SIDE_QUEST, ItemKind.AMBITION):
        fields: dict[str, Any] = {"title": item.title, "description": item.body}
        if kind is ItemKind.AMBITION:
            fields["target_on"] = item.due_on
            quest_kind = QuestKind.AMBITION
        else:
            fields["due_on"] = item.due_on
            quest_kind = QuestKind.GOAL if kind is ItemKind.GOAL else QuestKind.SIDE_QUEST
        if kind is ItemKind.GOAL and place is PlaceKind.AMBITION:
            fields["ambition_id"] = _int(item.place_key)
        container = create_container(session, quest_kind, fields)
        _result(item, quest_kind.value, container.id)
    elif kind is ItemKind.COMPLETE_TASK:
        task_id = _int(_need_target(item, "say which task you finished"))
        update_task(session, task_id, {"status": TaskStatus.COMPLETED})
        _result(item, "task", task_id)


def _session_time(
    item: CaptureItem, day: date, options: CaptureOptions
) -> tuple[datetime, datetime] | None:
    if item.start_time is None:
        return None
    tz = options.tz or load_settings().timezone
    start_at = as_utc(datetime.combine(day, item.start_time, tz))
    end_at = as_utc(datetime.combine(day, block_end(item.start_time, item.end_time), tz))
    if end_at <= start_at:
        # The night the clocks go forward skips an hour, so the times said can end up reversed.
        end_at = start_at + timedelta(minutes=DEFAULT_BLOCK_MINUTES)
    return start_at, end_at


def _unfile(session: Session, item: CaptureItem) -> None:
    kind = ItemKind(item.kind)
    if kind is ItemKind.NOTE and item.result_id is not None:
        if session.get(Note, item.result_id) is not None:
            delete_note(session, item.result_id)
    elif kind is ItemKind.HABIT_TICK and item.target and item.due_on is not None:
        if item.result_id is not None:
            clear_habit_day(session, item.target, item.due_on)
    else:
        raise ConflictError("only a note or a habit tick can be undone here")


def _result(item: CaptureItem, kind: str, result_id: int | None) -> None:
    item.result_kind = kind
    item.result_id = result_id


# --- views ----------------------------------------------------------------------------------


def capture_view(session: Session, row: Capture) -> CaptureView:
    assert row.id is not None
    items = _items(session, row.id)
    labels = _target_labels(session, items)
    item_views = [_item_view(item, labels) for item in items]
    return CaptureView(
        id=row.id,
        source=CaptureSource(row.source),
        status=CaptureStatus(row.status),
        transcript_raw=row.transcript_raw,
        transcript_clean=row.transcript_clean,
        parser=row.parser,
        error=row.error,
        occurred_on=row.occurred_on,
        created_at=row.created_at,
        needs_review=needs_review(
            [ItemState(item.state) for item in items], CaptureStatus(row.status)
        ),
        has_audio=row.audio_type is not None,
        audio_seconds=row.audio_seconds,
        language=row.language,
        items=item_views,
    )


def _item_view(item: CaptureItem, labels: dict[tuple[str, str], str]) -> ItemView:
    assert item.id is not None
    candidates = [
        PlaceView(
            kind=PlaceKind(raw["kind"]),
            key=str(raw["key"]),
            label=str(raw["label"]),
            score=float(raw["score"]) if raw.get("score") is not None else None,
        )
        for raw in item.candidates or []
    ]
    place = None
    if item.place_kind is not None and item.place_key is not None:
        place_kind = PlaceKind(item.place_kind)
        label = labels.get((place_kind.value, item.place_key)) or next(
            (c.label for c in candidates if (c.kind, c.key) == (place_kind, item.place_key)),
            "",
        )
        place = PlaceView(kind=place_kind, key=item.place_key, label=label)
    kind = ItemKind(item.kind)
    target_label = None
    if item.target is not None:
        target_kind = "metric" if kind is ItemKind.METRIC_VALUE else None
        target_kind = target_kind or (TARGET_KINDS[kind].value if kind in TARGET_KINDS else None)
        if target_kind is not None:
            target_label = labels.get((target_kind, item.target))
    return ItemView(
        id=item.id,
        capture_id=item.capture_id,
        position=item.position,
        kind=kind,
        state=ItemState(item.state),
        title=item.title,
        body=item.body,
        span=item.span,
        when_words=item.when_words,
        due_on=item.due_on,
        start_time=item.start_time,
        end_time=item.end_time,
        priority=None if item.priority is None else TaskPriority(item.priority),
        target=item.target,
        target_label=target_label,
        value=item.value,
        place=place,
        candidates=candidates,
        corrections=list(item.corrections or []),
        result_kind=item.result_kind,
        result_id=item.result_id,
        decided_at=item.decided_at,
    )


def _target_labels(session: Session, items: list[CaptureItem]) -> dict[tuple[str, str], str]:
    """Current names of the places and targets the items point at, so a rename shows."""
    wanted: dict[str, set[str]] = {}
    for item in items:
        if item.place_kind is not None and item.place_key is not None:
            wanted.setdefault(PlaceKind(item.place_kind).value, set()).add(item.place_key)
        if item.target is not None:
            kind = ItemKind(item.kind)
            if kind is ItemKind.METRIC_VALUE:
                wanted.setdefault("metric", set()).add(item.target)
            elif kind in TARGET_KINDS:
                wanted.setdefault(TARGET_KINDS[kind].value, set()).add(item.target)
    labels: dict[tuple[str, str], str] = {}
    models: dict[str, type[Any]] = {
        "ambition": Ambition,
        "goal": Goal,
        "milestone": Milestone,
        "chapter": Chapter,
        "side_quest": SideQuest,
        "task": Task,
    }
    for kind, keys in wanted.items():
        if kind in models:
            for key in keys:
                if key.isdigit() and (row := session.get(models[kind], int(key))) is not None:
                    labels[(kind, key)] = row.title
        elif kind == "habit":
            for habit in session.exec(select(Habit).where(col(Habit.slug).in_(keys))).all():
                labels[("habit", habit.slug)] = habit.name
        elif kind == "metric":
            for metric in session.exec(select(Metric).where(col(Metric.slug).in_(keys))).all():
                labels[("metric", metric.slug)] = metric.name
    return labels


def _item_row(capture: Capture, proposal: Proposal, position: int) -> CaptureItem:
    assert capture.id is not None
    first = proposal.places[0] if proposal.places else None
    return CaptureItem(
        capture_id=capture.id,
        position=position,
        kind=proposal.kind,
        state=ItemState.PROPOSED,
        title=_title(proposal.title or proposal.span),
        body=proposal.body,
        span=proposal.span or None,
        when_words=proposal.when.words or None,
        due_on=proposal.when.day,
        start_time=proposal.when.start,
        end_time=proposal.when.end,
        priority=proposal.priority,
        target=proposal.target,
        value=proposal.value,
        place_kind=None if first is None else first.kind,
        place_key=None if first is None else first.key,
        candidates=[
            {
                "kind": guess.kind.value,
                "key": guess.key,
                "label": guess.label,
                "score": round(guess.score, 3),
            }
            for guess in proposal.places
        ]
        or None,
        corrections=[],
    )


# --- helpers --------------------------------------------------------------------------------


def _items(session: Session, capture_id: int) -> list[CaptureItem]:
    return list(
        session.exec(
            select(CaptureItem)
            .where(CaptureItem.capture_id == capture_id)
            .order_by(col(CaptureItem.position), col(CaptureItem.id))
        ).all()
    )


def _require(session: Session, capture_id: int) -> Capture:
    row = session.get(Capture, capture_id)
    if row is None:
        raise NotFoundError("capture", capture_id)
    return row


def _require_item(session: Session, item_id: int) -> CaptureItem:
    row = session.get(CaptureItem, item_id)
    if row is None:
        raise NotFoundError("capture item", item_id)
    return row


def _require_state(item: CaptureItem, state: ItemState, verb: str) -> None:
    current = ItemState(item.state)
    if current is not state:
        raise ConflictError(f"this item is {current.value.replace('_', ' ')}, so you can't {verb}")


def _need_target(item: CaptureItem, message: str) -> str:
    if not item.target:
        raise ValidationError(message)
    return item.target


def _rule(check: Any) -> None:
    try:
        check()
    except CaptureRuleError as exc:
        raise ValidationError(str(exc)) from exc


def _int(value: str | None) -> int:
    try:
        return int(value or "")
    except ValueError as exc:
        raise ValidationError(f"{value!r} is not an id") from exc


def _title(value: object) -> str:
    text = str(value or "").strip()
    if not text:
        raise ValidationError("an item needs a title")
    return text


def run_capture(
    session_factory: Callable[[], Session], capture_id: int, options: CaptureOptions
) -> None:
    """Turn a capture's recording into text if it has one, then split it, in its own session
    after the request that stored it has answered. Anything unexpected marks the capture
    failed, so it shows with Try again; a speech server that is down only keeps the recording.
    """
    with _RUN, session_factory() as session:
        try:
            view = transcribe_capture(session, capture_id, options)
            if view.status is CaptureStatus.PARSING:
                parse_capture(session, capture_id, options)
        except Exception as exc:  # a background job must never die silently
            session.rollback()
            fail_capture(session, capture_id, f"Couldn't split this capture: {exc}")


def run_waiting_recordings(
    session_factory: Callable[[], Session], capture_ids: list[int], options: CaptureOptions
) -> None:
    """Convert recordings kept while the speech server was down, one after the other."""
    for capture_id in capture_ids:
        run_capture(session_factory, capture_id, options)


def resume_interrupted(
    session_factory: Callable[[], Session], options: CaptureOptions
) -> Thread | None:
    """Pick up captures that were being worked on when Atlas stopped, in the background. Their
    recording or text is still stored, so nothing has to be said again."""
    with session_factory() as session:
        rows = session.exec(
            select(Capture)
            .options(defer(col(Capture.audio_bytes)))
            .where(
                or_(
                    col(Capture.status).in_(_IN_PROGRESS),
                    (col(Capture.status) == CaptureStatus.RECORDED) & col(Capture.error).is_(None),
                )
            )
            .order_by(col(Capture.created_at), col(Capture.id))
        ).all()
        ids = [row.id for row in rows if row.id is not None]
        for row in rows:
            if CaptureStatus(row.status) is CaptureStatus.TRANSCRIBING:
                row.status = CaptureStatus.RECORDED
                session.add(row)
        session.commit()
    if not ids:
        return None
    worker = Thread(
        target=run_waiting_recordings,
        args=(session_factory, ids, options),
        name="atlas-resume-captures",
        daemon=True,
    )
    worker.start()
    return worker


def warm_models(session_factory: Callable[[], Session], options: CaptureOptions) -> None:
    """Load both local models while you are still speaking. A server that is down is left for
    the capture itself to report."""
    if options.speech is not None:
        with contextlib.suppress(SpeechError):
            warm_speech(options.speech)
    if options.model is not None and not _RUN.locked():
        with session_factory() as session:
            catalog = build_catalog(session, resolve_today(options.today))
        with contextlib.suppress(CaptureModelError):
            warm_model(options.model, catalog, transport=options.transport)
