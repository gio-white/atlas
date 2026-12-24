"""Your Google calendars, drawn beside Atlas sessions on the Plan. They are only ever read;
sending sessions to a calendar of Atlas's own is `calendar_push`.

Sign-in is OAuth with your own Google Cloud client (`ATLAS_GOOGLE_CLIENT_ID` / `_SECRET`). The
refresh token is stored in `google_account`; the calendar list is mirrored in `calendar_source`
so each calendar can be shown or hidden. Events are fetched on read and cached for a few minutes,
never stored."""

import contextlib
import secrets
import threading
import time as clock
import urllib.parse
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlmodel import Session, col, select

from atlas.db.models import CalendarSource, GoogleAccount
from atlas.domain.calendars import (
    CALENDAR_SCOPE,
    GOOGLE_API,
    GOOGLE_REVOKE_URL,
    GOOGLE_TOKEN_URL,
    SEND_SCOPE,
    consent_url,
    parse_calendar_list,
    parse_event,
)
from atlas.domain.instants import as_utc
from atlas.services.calendar_push import (
    PUSH_LOCK,
    CalendarPushView,
    adopt_push,
    push_view,
    sent_calendar_id,
    withdraw_upcoming,
)
from atlas.services.errors import ConflictError, NotFoundError, UpstreamError, ValidationError
from atlas.services.google_api import (
    RECONNECT,
    GoogleAuthError,
    GoogleHttp,
    api_get,
    connected_account,
    google_http,
    oauth_client,
    token_expiry,
)
from atlas.settings import GoogleClient, load_settings

EVENT_CACHE_SECONDS = 5 * 60
STATE_TTL_SECONDS = 15 * 60
MAX_RANGE = timedelta(days=62)


@dataclass(frozen=True, slots=True)
class CalendarView:
    id: int
    name: str
    color: str
    primary: bool
    visible: bool
    position: int


@dataclass(frozen=True, slots=True)
class CalendarsView:
    configured: bool
    account: str | None
    calendars: list[CalendarView]
    sessions: CalendarPushView


@dataclass(frozen=True, slots=True)
class CalendarEvent:
    calendar_id: int
    uid: str
    title: str
    start_at: datetime
    end_at: datetime
    all_day: bool
    location: str | None


@dataclass(frozen=True, slots=True)
class CalendarError:
    calendar_id: int | None
    message: str


@dataclass(frozen=True, slots=True)
class CalendarEvents:
    start: datetime
    end: datetime
    events: list[CalendarEvent]
    errors: list[CalendarError]


# --- Calendars -------------------------------------------------------------------------------


def calendars_view(session: Session) -> CalendarsView:
    account = connected_account(session)
    rows = session.exec(
        select(CalendarSource).order_by(col(CalendarSource.position), col(CalendarSource.id))
    ).all()
    return CalendarsView(
        configured=load_settings().google is not None,
        account=None if account is None else account.email,
        calendars=[_view(row) for row in rows],
        sessions=push_view(session),
    )


def update_calendar(session: Session, calendar_id: int, *, visible: bool) -> CalendarView:
    row = session.get(CalendarSource, calendar_id)
    if row is None:
        raise NotFoundError("calendar", calendar_id)
    row.visible = visible
    row.updated_at = datetime.now(UTC)
    session.add(row)
    session.commit()
    session.refresh(row)
    return _view(row)


def sync_calendars(session: Session, *, http: GoogleHttp | None = None) -> CalendarsView:
    """Re-read the account's calendar list: new calendars are added (shown if Google shows
    them), renamed and recoloured ones updated, removed ones dropped. Your toggles stay.
    The calendar Atlas sends sessions to is left out: they are on the Plan already."""
    account = connected_account(session)
    if account is None:
        raise ConflictError("connect Google Calendar first")
    client = google_http(http)
    payload = api_get(session, account, client, "/users/me/calendarList", {"maxResults": "250"})
    own = sent_calendar_id(session)
    entries = [entry for entry in parse_calendar_list(payload) if entry.external_id != own]
    existing = {
        row.external_id: row
        for row in session.exec(
            select(CalendarSource).where(CalendarSource.account_id == account.id)
        ).all()
    }
    now = datetime.now(UTC)
    for position, entry in enumerate(entries):
        row = existing.pop(entry.external_id, None)
        if row is None:
            assert account.id is not None
            row = CalendarSource(
                account_id=account.id,
                external_id=entry.external_id,
                name=entry.name,
                color=entry.color,
                primary=entry.primary,
                visible=entry.selected,
                position=position,
            )
        else:
            row.name, row.color, row.primary = entry.name, entry.color, entry.primary
            row.position = position
            row.updated_at = now
        session.add(row)
    for row in existing.values():
        session.delete(row)
    session.commit()
    _EVENTS.clear()
    return calendars_view(session)


# --- Sign-in ---------------------------------------------------------------------------------


def start_google_sign_in(*, redirect_uri: str, return_to: str, send: bool = False) -> str:
    """The consent URL to send the browser to. `return_to` is where the callback lands after;
    `send` also asks to keep an Atlas calendar and turns sending on once allowed."""
    google = oauth_client()
    state = secrets.token_urlsafe(24)
    _STATES.put(state, (_redirect(google, redirect_uri), return_to, send))
    return consent_url(google.client_id, _redirect(google, redirect_uri), state, send=send)


def finish_google_sign_in(
    session: Session, *, code: str, state: str, http: GoogleHttp | None = None
) -> str:
    """Trade the code for tokens, store the account, mirror its calendars. Returns `return_to`.
    A second account replaces the first: Atlas reads one Google account."""
    google = oauth_client()
    pending = _STATES.pop(state)
    if pending is None:
        raise ValidationError("this sign-in link has expired; start again from the Plan")
    redirect_uri, return_to, send = pending
    client = google_http(http)
    tokens = client.post_form(
        GOOGLE_TOKEN_URL,
        {
            "code": code,
            "client_id": google.client_id,
            "client_secret": google.client_secret,
            "redirect_uri": redirect_uri,
            "grant_type": "authorization_code",
        },
    )
    refresh_token = tokens.get("refresh_token")
    access_token = tokens.get("access_token")
    if not refresh_token or not access_token:
        raise UpstreamError("Google did not return a refresh token; try connecting again")
    # Google lets you untick a permission. No `scope` in the answer means all of them.
    granted = str(tokens.get("scope") or "").split()
    if granted and CALENDAR_SCOPE not in granted:
        raise ValidationError(
            "Atlas needs to see your calendars; connect again and tick every box Google shows"
        )
    allowed = SEND_SCOPE in granted if granted else send
    primary = client.get_json(f"{GOOGLE_API}/calendars/primary", {}, str(access_token))
    email = str(primary.get("id") or "Google account")
    with PUSH_LOCK:
        for old in session.exec(select(GoogleAccount)).all():
            _drop_account(session, old)
        session.flush()
        account = GoogleAccount(
            email=email,
            refresh_token=str(refresh_token),
            access_token=str(access_token),
            access_expires_at=token_expiry(tokens),
        )
        session.add(account)
        adopt_push(session, email, allowed=allowed, send=send)
        session.commit()
    session.refresh(account)
    sync_calendars(session, http=client)
    return return_to


def disconnect_google(session: Session, *, http: GoogleHttp | None = None) -> None:
    """Take the sessions still ahead off the Atlas calendar, forget the account, and ask
    Google to revoke the grant (best effort: Atlas forgets the tokens even if Google cannot be
    reached)."""
    account = connected_account(session)
    if account is None:
        return
    with PUSH_LOCK:
        _disconnect(session, account, google_http(http))
    _EVENTS.clear()


def _disconnect(session: Session, account: GoogleAccount, client: GoogleHttp) -> None:
    withdraw_upcoming(session, account, client)
    with contextlib.suppress(UpstreamError):
        client.post_form(GOOGLE_REVOKE_URL, {"token": account.refresh_token})
    _drop_account(session, account)
    session.commit()


# --- Events ----------------------------------------------------------------------------------


def calendar_events(
    session: Session,
    *,
    start: datetime,
    end: datetime,
    refresh: bool = False,
    http: GoogleHttp | None = None,
) -> CalendarEvents:
    """Events of every calendar, shown or hidden, overlapping [start, end): hidden ones are
    included so the SPA can toggle a calendar without a refetch. A calendar Google will not
    read adds an entry to `errors`; the others still answer. No account: no events."""
    start, end = as_utc(start), as_utc(end)
    if end <= start:
        raise ValidationError("end must be after start")
    if end - start > MAX_RANGE:
        raise ValidationError("ask for at most 62 days of events at a time")
    account = connected_account(session)
    if account is None:
        return CalendarEvents(start=start, end=end, events=[], errors=[])
    client = google_http(http)
    zone = load_settings().timezone
    events: list[CalendarEvent] = []
    errors: list[CalendarError] = []
    rows = session.exec(select(CalendarSource).where(CalendarSource.account_id == account.id)).all()
    for row in rows:
        assert row.id is not None
        key = (row.id, start, end)
        cached = None if refresh else _EVENTS.get(key)
        if cached is None:
            try:
                cached = _fetch_events(session, account, client, row, start, end, zone)
            except GoogleAuthError:
                return CalendarEvents(
                    start=start, end=end, events=[], errors=[CalendarError(None, RECONNECT)]
                )
            except UpstreamError as exc:
                errors.append(CalendarError(calendar_id=row.id, message=str(exc)))
                continue
            _EVENTS.put(key, cached)
        events.extend(cached)
    events.sort(key=lambda event: (not event.all_day, event.start_at, event.calendar_id))
    return CalendarEvents(start=start, end=end, events=events, errors=errors)


def _fetch_events(
    session: Session,
    account: GoogleAccount,
    client: GoogleHttp,
    row: CalendarSource,
    start: datetime,
    end: datetime,
    zone: Any,
) -> list[CalendarEvent]:
    assert row.id is not None
    found: list[CalendarEvent] = []
    page: str | None = None
    path = f"/calendars/{urllib.parse.quote(row.external_id, safe='')}/events"
    for _ in range(10):
        params = {
            "timeMin": start.isoformat().replace("+00:00", "Z"),
            "timeMax": end.isoformat().replace("+00:00", "Z"),
            "singleEvents": "true",
            "orderBy": "startTime",
            "maxResults": "2500",
        }
        if page:
            params["pageToken"] = page
        payload = api_get(session, account, client, path, params)
        for item in payload.get("items", []):
            event = parse_event(item, zone)
            if event is None:
                continue
            found.append(
                CalendarEvent(
                    calendar_id=row.id,
                    uid=event.uid,
                    title=event.title,
                    start_at=event.start_at,
                    end_at=event.end_at,
                    all_day=event.all_day,
                    location=event.location,
                )
            )
        page = payload.get("nextPageToken")
        if not page:
            break
    return found


def clear_calendar_cache() -> None:
    _EVENTS.clear()
    _STATES.clear()


# --- Helpers ---------------------------------------------------------------------------------


class _TtlStore[K, V]:
    def __init__(self, seconds: int) -> None:
        self._seconds = seconds
        self._lock = threading.Lock()
        self._items: dict[K, tuple[float, V]] = {}

    def get(self, key: K) -> V | None:
        with self._lock:
            hit = self._items.get(key)
        if hit is None or clock.monotonic() - hit[0] >= self._seconds:
            return None
        return hit[1]

    def pop(self, key: K) -> V | None:
        with self._lock:
            hit = self._items.pop(key, None)
        if hit is None or clock.monotonic() - hit[0] >= self._seconds:
            return None
        return hit[1]

    def put(self, key: K, value: V) -> None:
        now = clock.monotonic()
        with self._lock:
            # Weeks you paged past are never asked for again, so expired ones are dropped here.
            self._items = {
                kept: hit for kept, hit in self._items.items() if now - hit[0] < self._seconds
            }
            self._items[key] = (now, value)

    def clear(self) -> None:
        with self._lock:
            self._items.clear()


_EVENTS: _TtlStore[tuple[int, datetime, datetime], list[CalendarEvent]] = _TtlStore(
    EVENT_CACHE_SECONDS
)
_STATES: _TtlStore[str, tuple[str, str, bool]] = _TtlStore(STATE_TTL_SECONDS)


def _redirect(google: GoogleClient, derived: str) -> str:
    return google.redirect_uri or derived


def _drop_account(session: Session, account: GoogleAccount) -> None:
    for row in session.exec(
        select(CalendarSource).where(CalendarSource.account_id == account.id)
    ).all():
        session.delete(row)
    session.delete(account)


def _view(row: CalendarSource) -> CalendarView:
    assert row.id is not None
    return CalendarView(
        id=row.id,
        name=row.name,
        color=row.color,
        primary=row.primary,
        visible=row.visible,
        position=row.position,
    )
