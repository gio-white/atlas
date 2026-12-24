from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field

from atlas.domain.phone import HealthKind


class PhoneKeyCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=60)


class NewPhoneKeyOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    key: str


class PhoneKeyOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    created_at: datetime
    last_used_at: datetime | None


class DeliveryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    received_at: datetime
    sender: str
    counts: dict[str, int]
    problems: list[str]


class FigureOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    kind: HealthKind
    unit: str
    days: int
    latest_day: date
    latest_value: float


class PhoneStatusOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    keys: list[PhoneKeyOut]
    last_delivery: DeliveryOut | None
    nights: int
    screen_days: int
    workouts: int
    figures: list[FigureOut]
    other_nights: int
    other_screen_sessions: int


class HistoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    saved: bool
    counts: dict[str, int]
    first_day: date | None
    last_day: date | None
    skipped: int
