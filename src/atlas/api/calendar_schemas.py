"""Request and response bodies for `/calendars` (Google Calendar)."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict


class _Read(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class _Write(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CalendarOut(_Read):
    id: int
    name: str
    color: str
    primary: bool
    visible: bool
    position: int


class CalendarPushOut(_Read):
    enabled: bool
    allowed: bool
    pending: int
    sent_at: datetime | None
    error: str | None
    needs_sign_in: bool


class CalendarsOut(_Read):
    configured: bool
    account: str | None
    redirect_uri: str
    calendars: list[CalendarOut]
    sessions: CalendarPushOut


class CalendarEventOut(_Read):
    calendar_id: int
    uid: str
    title: str
    start_at: datetime
    end_at: datetime
    all_day: bool
    location: str | None


class CalendarErrorOut(_Read):
    calendar_id: int | None
    message: str


class CalendarEventsOut(_Read):
    start: datetime
    end: datetime
    events: list[CalendarEventOut]
    errors: list[CalendarErrorOut]


class CalendarUpdate(_Write):
    visible: bool


class CalendarPushUpdate(_Write):
    enabled: bool


class GoogleConnect(_Write):
    return_to: str = "/quests/plan"
    send_sessions: bool = False


class GoogleConnectOut(BaseModel):
    url: str
