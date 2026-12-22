"""Google Calendar: the consent URL, turning Google's calendar list and event JSON into plain
values, and a session into the event Atlas sends. No I/O here; the services do the HTTP."""

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta, tzinfo
from typing import Any
from urllib.parse import urlencode

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke"
GOOGLE_API = "https://www.googleapis.com/calendar/v3"
CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.readonly"
SEND_SCOPE = "https://www.googleapis.com/auth/calendar.app.created"
"""Reaches only calendars this app made itself, never your own."""
SENT_CALENDAR_NAME = "Atlas"
SENT_EVENT_NOTE = "Planned in Atlas. Change it there: edits made here are put back."
_SENT_MARK = "atlas"
DEFAULT_CALENDAR_COLOR = "#7c8db5"


@dataclass(frozen=True, slots=True)
class CalendarEntry:
    """One row of the account's calendar list."""

    external_id: str
    name: str
    color: str
    primary: bool
    selected: bool


@dataclass(frozen=True, slots=True)
class EventView:
    uid: str
    title: str
    start_at: datetime
    end_at: datetime
    all_day: bool
    location: str | None


def consent_url(client_id: str, redirect_uri: str, state: str, *, send: bool = False) -> str:
    """Google's consent page. `access_type=offline` and `prompt=consent` make Google hand out a
    refresh token every time, so reconnecting always repairs a revoked or expired grant.
    `send` also asks to keep a calendar of Atlas's own."""
    query = urlencode(
        {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": f"{CALENDAR_SCOPE} {SEND_SCOPE}" if send else CALENDAR_SCOPE,
            "access_type": "offline",
            "prompt": "consent",
            "include_granted_scopes": "true",
            "state": state,
        }
    )
    return f"{GOOGLE_AUTH_URL}?{query}"


def parse_calendar_list(payload: dict[str, Any]) -> list[CalendarEntry]:
    """Calendars in Google's order (primary first), hidden and deleted ones left out."""
    entries = [
        CalendarEntry(
            external_id=str(item["id"]),
            name=str(item.get("summaryOverride") or item.get("summary") or item["id"]),
            color=str(item.get("backgroundColor") or DEFAULT_CALENDAR_COLOR),
            primary=bool(item.get("primary", False)),
            selected=bool(item.get("selected", False)) or bool(item.get("primary", False)),
        )
        for item in payload.get("items", [])
        if "id" in item and not item.get("deleted") and not item.get("hidden")
    ]
    return sorted(entries, key=lambda entry: not entry.primary)


def parse_event(item: dict[str, Any], zone: tzinfo) -> EventView | None:
    """An event of `events.list` (with `singleEvents=true`), or None for one that should not be
    drawn: cancelled, declined by you, or without times. An all-day event spans its local days
    in `zone`; its end date is exclusive, as Google sends it."""
    if item.get("status") == "cancelled":
        return None
    if any(a.get("self") and a.get("responseStatus") == "declined" for a in _attendees(item)):
        return None
    start, end = item.get("start") or {}, item.get("end") or {}
    all_day = "date" in start and "dateTime" not in start
    try:
        if all_day:
            start_at = _local_midnight(date.fromisoformat(start["date"]), zone)
            end_at = _local_midnight(date.fromisoformat(end.get("date", start["date"])), zone)
        else:
            start_at = _instant(start["dateTime"], zone)
            end_at = _instant(end.get("dateTime", start["dateTime"]), zone)
    except (KeyError, ValueError):
        return None
    if all_day and end_at <= start_at:
        end_at = _local_midnight(date.fromisoformat(start["date"]) + timedelta(days=1), zone)
    location = str(item.get("location") or "").strip() or None
    return EventView(
        uid=str(item.get("id") or item.get("iCalUID") or start_at.isoformat()),
        title=str(item.get("summary") or "").strip() or "Busy",
        start_at=start_at,
        end_at=max(end_at, start_at),
        all_day=all_day,
        location=location,
    )


@dataclass(frozen=True, slots=True)
class SentSession:
    """What Google should show for one session. Two equal values need no request."""

    title: str
    start_at: datetime
    end_at: datetime

    @property
    def fingerprint(self) -> str:
        return f"{self.start_at.isoformat()}|{self.end_at.isoformat()}|{self.title}"

    def event(self) -> dict[str, Any]:
        """The whole event, so sending it again also undoes anything changed in Google."""
        return {
            "summary": self.title,
            "description": SENT_EVENT_NOTE,
            "status": "confirmed",
            "start": {"dateTime": _wire(self.start_at)},
            "end": {"dateTime": _wire(self.end_at)},
            "extendedProperties": {"private": {_SENT_MARK: "session"}},
        }


def sent_session(
    title: str, start_at: datetime, end_at: datetime, *, completed: bool
) -> SentSession:
    return SentSession(
        title=f"✓ {title}" if completed else title,
        start_at=start_at.astimezone(UTC),
        end_at=end_at.astimezone(UTC),
    )


def is_sent_event(item: dict[str, Any]) -> bool:
    """Whether Atlas made this event. One you added to the Atlas calendar by hand is not."""
    private = (item.get("extendedProperties") or {}).get("private") or {}
    return private.get(_SENT_MARK) == "session"


def event_fingerprint(item: dict[str, Any]) -> str:
    """`SentSession.fingerprint` of an event as Google has it; empty when it cannot match (made
    all-day or recurring)."""
    if item.get("recurrence"):
        return ""
    try:
        start = _instant(item["start"]["dateTime"], UTC)
        end = _instant(item["end"]["dateTime"], UTC)
    except (KeyError, ValueError):
        return ""
    return SentSession(str(item.get("summary") or ""), start, end).fingerprint


def _wire(value: datetime) -> str:
    return value.isoformat().replace("+00:00", "Z")


def _attendees(item: dict[str, Any]) -> list[dict[str, Any]]:
    attendees = item.get("attendees")
    return attendees if isinstance(attendees, list) else []


def _instant(raw: str, zone: tzinfo) -> datetime:
    value = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    if value.tzinfo is None:
        value = value.replace(tzinfo=zone)
    return value.astimezone(UTC)


def _local_midnight(day: date, zone: tzinfo) -> datetime:
    return datetime.combine(day, time.min, tzinfo=zone).astimezone(UTC)
