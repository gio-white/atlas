"""Google Calendar, read only, drawn beside Atlas sessions on the Plan.

Sign-in is OAuth with your own Google Cloud client (`ATLAS_GOOGLE_CLIENT_ID` / `_SECRET`). The
refresh token is stored in `google_account`; the calendar list is mirrored in `calendar_source`
so each calendar can be shown or hidden. Events are fetched on read and cached for a few minutes,
never stored."""

import contextlib
import json
import secrets
import threading
import time as clock
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol

from sqlmodel import Session, col, select

from atlas.db.models import CalendarSource, GoogleAccount
from atlas.domain.calendars import (
    GOOGLE_API,
    GOOGLE_REVOKE_URL,
    GOOGLE_TOKEN_URL,
    consent_url,
    parse_calendar_list,
    parse_event,
)
from atlas.domain.quests import as_utc
from atlas.services.errors import ConflictError, NotFoundError, UpstreamError, ValidationError
from atlas.settings import GoogleClient, load_settings

FETCH_TIMEOUT_SECONDS = 10
EVENT_CACHE_SECONDS = 5 * 60
STATE_TTL_SECONDS = 15 * 60
MAX_RANGE = timedelta(days=62)
NOT_CONFIGURED = (
    "Google Calendar is not set up: set ATLAS_GOOGLE_CLIENT_ID and ATLAS_GOOGLE_CLIENT_SECRET "
    "and restart Atlas"
)
RECONNECT = "Google sign-in has expired or was revoked. Reconnect Google Calendar."


class GoogleHttp(Protocol):
    """The two calls Atlas makes to Google. Tests pass a fake; `UrllibGoogleHttp` is real."""

    def post_form(self, url: str, data: dict[str, str]) -> dict[str, Any]: ...

    def get_json(self, url: str, params: dict[str, str], token: str) -> dict[str, Any]: ...


class GoogleAuthError(UpstreamError):
    """Google refused the token (401, or `invalid_grant` on refresh)."""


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
    account = _account(session)
    rows = session.exec(
        select(CalendarSource).order_by(col(CalendarSource.position), col(CalendarSource.id))
    ).all()
    return CalendarsView(
        configured=load_settings().google is not None,
        account=None if account is None else account.email,
        calendars=[_view(row) for row in rows],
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
    them), renamed and recoloured ones updated, removed ones dropped. Your toggles stay."""
    account = _account(session)
    if account is None:
        raise ConflictError("connect Google Calendar first")
    client = _http(http)
    payload = _api(session, account, client, "/users/me/calendarList", {"maxResults": "250"})
    entries = parse_calendar_list(payload)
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


def start_google_sign_in(*, redirect_uri: str, return_to: str) -> str:
    """The consent URL to send the browser to. `return_to` is where the callback lands after."""
    google = _client()
    state = secrets.token_urlsafe(24)
    _STATES.put(state, (_redirect(google, redirect_uri), return_to))
    return consent_url(google.client_id, _redirect(google, redirect_uri), state)


def finish_google_sign_in(
    session: Session, *, code: str, state: str, http: GoogleHttp | None = None
) -> str:
    """Trade the code for tokens, store the account, mirror its calendars. Returns `return_to`.
    A second account replaces the first: Atlas reads one Google account."""
    google = _client()
    pending = _STATES.pop(state)
    if pending is None:
        raise ValidationError("this sign-in link has expired; start again from the Plan")
    redirect_uri, return_to = pending
    client = _http(http)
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
    primary = client.get_json(f"{GOOGLE_API}/calendars/primary", {}, str(access_token))
    email = str(primary.get("id") or "Google account")
    for old in session.exec(select(GoogleAccount)).all():
        _drop_account(session, old)
    account = GoogleAccount(
        email=email,
        refresh_token=str(refresh_token),
        access_token=str(access_token),
        access_expires_at=_expiry(tokens),
    )
    session.add(account)
    session.commit()
    session.refresh(account)
    sync_calendars(session, http=client)
    return return_to


def disconnect_google(session: Session, *, http: GoogleHttp | None = None) -> None:
    """Forget the account and its calendars, and ask Google to revoke the grant (best effort:
    Atlas forgets the tokens even if Google cannot be reached)."""
    account = _account(session)
    if account is None:
        return
    with contextlib.suppress(UpstreamError):
        _http(http).post_form(GOOGLE_REVOKE_URL, {"token": account.refresh_token})
    _drop_account(session, account)
    session.commit()
    _EVENTS.clear()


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
    account = _account(session)
    if account is None:
        return CalendarEvents(start=start, end=end, events=[], errors=[])
    client = _http(http)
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
        payload = _api(session, account, client, path, params)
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


# --- HTTP ------------------------------------------------------------------------------------


class UrllibGoogleHttp:
    def post_form(self, url: str, data: dict[str, str]) -> dict[str, Any]:
        body = urllib.parse.urlencode(data).encode()
        request = urllib.request.Request(url, data=body, method="POST")
        request.add_header("Content-Type", "application/x-www-form-urlencoded")
        return _send(request)

    def get_json(self, url: str, params: dict[str, str], token: str) -> dict[str, Any]:
        query = f"?{urllib.parse.urlencode(params)}" if params else ""
        request = urllib.request.Request(f"{url}{query}")
        request.add_header("Authorization", f"Bearer {token}")
        return _send(request)


def _send(request: urllib.request.Request) -> dict[str, Any]:
    try:
        with urllib.request.urlopen(request, timeout=FETCH_TIMEOUT_SECONDS) as response:
            raw = response.read()
    except urllib.error.HTTPError as exc:
        detail = _error_detail(exc)
        if exc.code == 401 or detail == "invalid_grant":
            raise GoogleAuthError(RECONNECT) from exc
        raise UpstreamError(f"Google answered {exc.code}{f': {detail}' if detail else ''}") from exc
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        reason = getattr(exc, "reason", exc)
        raise UpstreamError(f"could not reach Google: {reason}") from exc
    if not raw:
        return {}
    try:
        payload = json.loads(raw)
    except ValueError as exc:
        raise UpstreamError("Google sent an answer Atlas could not read") from exc
    return payload if isinstance(payload, dict) else {}


def _error_detail(exc: urllib.error.HTTPError) -> str:
    try:
        payload = json.loads(exc.read() or b"{}")
    except ValueError:
        return ""
    error = payload.get("error") if isinstance(payload, dict) else None
    if isinstance(error, str):
        return error
    if isinstance(error, dict):
        return str(error.get("message") or "")
    return ""


def _api(
    session: Session,
    account: GoogleAccount,
    client: GoogleHttp,
    path: str,
    params: dict[str, str],
) -> dict[str, Any]:
    """GET a Calendar API path with a fresh access token, refreshing once on a 401."""
    token = _access_token(session, account, client)
    try:
        return client.get_json(f"{GOOGLE_API}{path}", params, token)
    except GoogleAuthError:
        token = _access_token(session, account, client, force=True)
        return client.get_json(f"{GOOGLE_API}{path}", params, token)


def _access_token(
    session: Session, account: GoogleAccount, client: GoogleHttp, *, force: bool = False
) -> str:
    expires = None if account.access_expires_at is None else as_utc(account.access_expires_at)
    fresh = expires is not None and expires - timedelta(minutes=1) > datetime.now(UTC)
    if account.access_token and fresh and not force:
        return account.access_token
    google = _client()
    tokens = client.post_form(
        GOOGLE_TOKEN_URL,
        {
            "refresh_token": account.refresh_token,
            "client_id": google.client_id,
            "client_secret": google.client_secret,
            "grant_type": "refresh_token",
        },
    )
    token = tokens.get("access_token")
    if not token:
        raise GoogleAuthError(RECONNECT)
    account.access_token = str(token)
    account.access_expires_at = _expiry(tokens)
    account.updated_at = datetime.now(UTC)
    session.add(account)
    session.commit()
    session.refresh(account)
    return account.access_token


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
        with self._lock:
            self._items[key] = (clock.monotonic(), value)

    def clear(self) -> None:
        with self._lock:
            self._items.clear()


_EVENTS: _TtlStore[tuple[int, datetime, datetime], list[CalendarEvent]] = _TtlStore(
    EVENT_CACHE_SECONDS
)
_STATES: _TtlStore[str, tuple[str, str]] = _TtlStore(STATE_TTL_SECONDS)


def _client() -> GoogleClient:
    google = load_settings().google
    if google is None:
        raise ConflictError(NOT_CONFIGURED)
    return google


def _redirect(google: GoogleClient, derived: str) -> str:
    return google.redirect_uri or derived


def _http(http: GoogleHttp | None) -> GoogleHttp:
    return http if http is not None else UrllibGoogleHttp()


def _account(session: Session) -> GoogleAccount | None:
    return session.exec(select(GoogleAccount).order_by(col(GoogleAccount.id))).first()


def _drop_account(session: Session, account: GoogleAccount) -> None:
    for row in session.exec(
        select(CalendarSource).where(CalendarSource.account_id == account.id)
    ).all():
        session.delete(row)
    session.delete(account)


def _expiry(tokens: dict[str, Any]) -> datetime | None:
    seconds = tokens.get("expires_in")
    if not isinstance(seconds, int | float):
        return None
    return datetime.now(UTC) + timedelta(seconds=float(seconds))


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
