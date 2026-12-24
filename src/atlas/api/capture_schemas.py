"""Request and response bodies for captures and notes."""

from datetime import date, datetime, time

from pydantic import BaseModel, ConfigDict, Field

from atlas.api.days import Day
from atlas.domain import TaskPriority
from atlas.domain.capture import CaptureSource, CaptureStatus, ItemKind, ItemState, PlaceKind


class _Read(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class PlaceOut(_Read):
    kind: PlaceKind
    key: str
    label: str
    score: float | None = None


class CaptureItemOut(_Read):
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
    place: PlaceOut | None
    candidates: list[PlaceOut]
    corrections: list[str]
    result_kind: str | None
    result_id: int | None
    decided_at: datetime | None


class CaptureOut(_Read):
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
    has_audio: bool
    audio_seconds: float | None
    language: str | None
    items: list[CaptureItemOut]


class WaitingOut(BaseModel):
    converting: int


class CaptureCreate(BaseModel):
    text: str = Field(min_length=1)
    occurred_on: Day | None = None


class CaptureRetry(BaseModel):
    text: str | None = None


class CaptureItemUpdate(BaseModel):
    kind: ItemKind | None = None
    title: str | None = None
    body: str | None = None
    due_on: Day | None = None
    start_time: time | None = None
    end_time: time | None = None
    priority: TaskPriority | None = None
    target: str | None = None
    value: float | None = None
    place_kind: PlaceKind | None = None
    place_key: str | None = None


class NoteLinkOut(_Read):
    kind: PlaceKind
    id: int
    key: str
    label: str


class NoteOut(_Read):
    id: int
    text: str
    occurred_on: date
    link: NoteLinkOut | None
    capture_item_id: int | None
    created_at: datetime
    updated_at: datetime


class NoteCreate(BaseModel):
    text: str = Field(min_length=1)
    occurred_on: Day | None = None
    link_kind: PlaceKind | None = None
    link_id: int | None = None


class NoteUpdate(BaseModel):
    text: str | None = None
    occurred_on: Day | None = None
    link_kind: PlaceKind | None = None
    link_id: int | None = None
