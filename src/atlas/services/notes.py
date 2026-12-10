"""Notes: thoughts you keep, on an item or unlinked."""

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any

from sqlmodel import Session, col, select

from atlas.db.models import Ambition, Chapter, Goal, Habit, Milestone, Note, SideQuest, Task
from atlas.domain.capture import PlaceKind
from atlas.services.clock import resolve_today
from atlas.services.errors import NotFoundError, ValidationError

LINK_COLUMNS: dict[PlaceKind, str] = {
    PlaceKind.AMBITION: "ambition_id",
    PlaceKind.GOAL: "goal_id",
    PlaceKind.MILESTONE: "milestone_id",
    PlaceKind.CHAPTER: "chapter_id",
    PlaceKind.SIDE_QUEST: "side_quest_id",
    PlaceKind.TASK: "task_id",
    PlaceKind.HABIT: "habit_id",
}
_LINK_MODELS: dict[PlaceKind, type[Any]] = {
    PlaceKind.AMBITION: Ambition,
    PlaceKind.GOAL: Goal,
    PlaceKind.MILESTONE: Milestone,
    PlaceKind.CHAPTER: Chapter,
    PlaceKind.SIDE_QUEST: SideQuest,
    PlaceKind.TASK: Task,
    PlaceKind.HABIT: Habit,
}


@dataclass(frozen=True)
class NoteLink:
    kind: PlaceKind
    id: int
    key: str
    label: str


@dataclass(frozen=True)
class NoteView:
    id: int
    text: str
    occurred_on: date
    link: NoteLink | None
    capture_item_id: int | None
    created_at: datetime
    updated_at: datetime


def create_note(
    session: Session,
    text: str,
    *,
    occurred_on: date | None = None,
    link_kind: PlaceKind | None = None,
    link_id: int | None = None,
    capture_item_id: int | None = None,
    now: datetime | None = None,
) -> NoteView:
    now = now or datetime.now(UTC)
    row = Note(
        text=_text(text),
        occurred_on=occurred_on or resolve_today(None),
        capture_item_id=capture_item_id,
        created_at=now,
        updated_at=now,
    )
    _set_link(session, row, link_kind, link_id)
    session.add(row)
    session.commit()
    session.refresh(row)
    return note_view(session, row)


def list_notes(
    session: Session,
    *,
    linked: bool | None = None,
    link_kind: PlaceKind | None = None,
    link_id: int | None = None,
    limit: int = 200,
) -> list[NoteView]:
    """Notes, newest first. `linked=False` lists unlinked notes; a link kind and id list the
    notes on that item."""
    query = select(Note)
    if (link_kind is None) != (link_id is None):
        raise ValidationError("link_kind and link_id go together")
    if link_kind is not None:
        query = query.where(col(getattr(Note, LINK_COLUMNS[PlaceKind(link_kind)])) == link_id)
    rows = session.exec(query.order_by(col(Note.occurred_on).desc(), col(Note.id).desc())).all()
    views = [note_view(session, row) for row in rows]
    if linked is not None:
        views = [view for view in views if (view.link is not None) == linked]
    return views[:limit]


def get_note(session: Session, note_id: int) -> NoteView:
    return note_view(session, _require(session, note_id))


def update_note(session: Session, note_id: int, fields: Mapping[str, Any]) -> NoteView:
    row = _require(session, note_id)
    data = dict(fields)
    if "text" in data:
        row.text = _text(data.pop("text"))
    if "occurred_on" in data and data["occurred_on"] is not None:
        row.occurred_on = data.pop("occurred_on")
    if "link_kind" in data or "link_id" in data:
        _set_link(session, row, data.pop("link_kind", None), data.pop("link_id", None))
    data.pop("occurred_on", None)
    if data:
        raise ValidationError(f"cannot update {', '.join(sorted(data))} on a note")
    row.updated_at = datetime.now(UTC)
    session.add(row)
    session.commit()
    session.refresh(row)
    return note_view(session, row)


def delete_note(session: Session, note_id: int) -> None:
    session.delete(_require(session, note_id))
    session.commit()


def note_view(session: Session, row: Note) -> NoteView:
    link: NoteLink | None = None
    for kind, column in LINK_COLUMNS.items():
        value = getattr(row, column)
        if value is not None:
            target = session.get(_LINK_MODELS[kind], value)
            label = getattr(target, "title", None) or getattr(target, "name", "")
            key = target.slug if kind is PlaceKind.HABIT else str(value)
            link = NoteLink(kind=kind, id=value, key=key, label=label)
            break
    assert row.id is not None
    return NoteView(
        id=row.id,
        text=row.text,
        occurred_on=row.occurred_on,
        link=link,
        capture_item_id=row.capture_item_id,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def link_id_for(session: Session, kind: PlaceKind, key: str) -> int:
    """The row id behind a place key: the id itself, or a habit's slug."""
    if PlaceKind(kind) is PlaceKind.HABIT:
        habit = session.exec(select(Habit).where(Habit.slug == key)).first()
        if habit is None or habit.id is None:
            raise ValidationError(f"habit {key!r} does not exist")
        return habit.id
    try:
        return int(key)
    except ValueError as exc:
        raise ValidationError(f"{key!r} is not a {kind.value} id") from exc


def _set_link(
    session: Session, row: Note, link_kind: PlaceKind | str | None, link_id: int | None
) -> None:
    if (link_kind is None) != (link_id is None):
        raise ValidationError("link_kind and link_id go together")
    for column in LINK_COLUMNS.values():
        setattr(row, column, None)
    if link_kind is None or link_id is None:
        return
    kind = PlaceKind(link_kind)
    if session.get(_LINK_MODELS[kind], link_id) is None:
        raise ValidationError(f"{kind.value.replace('_', ' ')} {link_id} does not exist")
    setattr(row, LINK_COLUMNS[kind], link_id)


def _require(session: Session, note_id: int) -> Note:
    row = session.get(Note, note_id)
    if row is None:
        raise NotFoundError("note", note_id)
    return row


def _text(value: object) -> str:
    text = str(value or "").strip()
    if not text:
        raise ValidationError("a note needs some text")
    return text
