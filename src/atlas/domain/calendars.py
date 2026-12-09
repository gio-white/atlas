"""Google Calendar, read only: the consent URL, and turning Google's calendar list and event
JSON into plain values. No I/O here; `atlas.services.calendars` does the HTTP."""

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta, tzinfo
from typing import Any
from urllib.parse import urlencode

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke"
GOOGLE_API = "https://www.googleapis.com/calendar/v3"
CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.readonly"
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


def consent_url(client_id: str, redirect_uri: str, state: str) -> str:
    """Google's consent page. `access_type=offline` and `prompt=consent` make Google hand out a
    refresh token every time, so reconnecting always repairs a revoked or expired grant."""
    query = urlencode(
        {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": CALENDAR_SCOPE,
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
