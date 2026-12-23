"""Sending sessions to Google, one way: Atlas makes its own "Atlas" calendar in the connected
account and keeps it matching the Plan.

Every push compares what the calendar should hold with what Google was last sent
(`calendar_push_event`) and sends only the differences, so it does not matter where a session
changed (Plan, a task closed or renamed, an import, a voice capture) or whether Google could be
reached at the time. `PushWorker` runs it in the background while the server is up."""

import contextlib
import logging
import secrets
import threading
import time as clock
import urllib.parse
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlmodel import Session, col, delete, or_, select

from atlas.db.models import (
    CalendarPush,
    CalendarPushEvent,
    GoogleAccount,
    Task,
    TimeBlock,
)
from atlas.domain import TimeBlockStatus
from atlas.domain.calendars import (
    SENT_CALENDAR_NAME,
    SentSession,
    event_fingerprint,
    is_sent_event,
    sent_session,
)
from atlas.domain.instants import as_utc
from atlas.services.errors import ConflictError, ServiceError, UpstreamError
from atlas.services.google_api import (
    RECONNECT,
    GoogleAuthError,
    GoogleHttp,
    GoogleStatusError,
    UrllibGoogleHttp,
    api_get,
    api_send,
    connected_account,
    google_http,
)
from atlas.settings import load_settings

logger = logging.getLogger(__name__)

KEEP = timedelta(days=30)
"""Sessions that ended longer ago are left in Google as they are."""
LOOK_SECONDS = 10
CHECK_SECONDS = 15 * 60
MAX_WAIT_SECONDS = 15 * 60
GONE = frozenset({404, 410})
CALENDAR_DELETED = (
    "The Atlas calendar was deleted in Google, so Atlas stopped sending sessions. Turn it on "
    "again to make a new one."
)
NOT_ALLOWED = (
    "The box for the Atlas calendar was left unticked at Google, so your sessions are not sent."
)

PUSH_LOCK = threading.RLock()
"""One push at a time, and never while the account is being connected or disconnected."""


@dataclass(frozen=True, slots=True)
class CalendarPushView:
    enabled: bool
    allowed: bool
    pending: int
    sent_at: datetime | None
    error: str | None
    needs_sign_in: bool


class _CalendarDeleted(Exception):
    pass


# --- Settings --------------------------------------------------------------------------------


def push_view(session: Session, *, now: datetime | None = None) -> CalendarPushView:
    push = _push(session)
    if push is None:
        return CalendarPushView(False, False, 0, None, None, False)
    changes = _changes(session, push, _now(now))
    return CalendarPushView(
        enabled=push.enabled,
        allowed=push.allowed,
        pending=len(changes),
        sent_at=None if push.sent_at is None else as_utc(push.sent_at),
        error=push.error,
        needs_sign_in=push.error == RECONNECT,
    )


def sends_sessions(session: Session) -> bool:
    push = _push(session)
    return push is not None and push.enabled


def sent_calendar_id(session: Session) -> str | None:
    push = _push(session)
    return None if push is None else push.calendar_id


def set_sending(session: Session, *, enabled: bool) -> None:
    """Turn sending on or off. Off takes the sessions still ahead out of Google at the next push
    and leaves the past ones there."""
    push = _push(session)
    if connected_account(session) is None:
        raise ConflictError("connect Google Calendar first")
    if push is None or (enabled and not push.allowed):
        if not enabled:
            return
        raise ConflictError("Google has to allow the Atlas calendar first; sign in again")
    push.enabled = enabled
    push.error = None
    push.updated_at = datetime.now(UTC)
    session.add(push)
    session.commit()


def adopt_push(session: Session, email: str, *, allowed: bool, send: bool) -> None:
    """After a sign-in: go on with this account's calendar, or start afresh for another account
    (its calendar can no longer be reached). The caller commits."""
    push = session.exec(select(CalendarPush)).first()
    if push is not None and push.email != email:
        session.exec(delete(CalendarPushEvent))
        session.delete(push)
        session.flush()
        push = None
    if push is None:
        push = CalendarPush(email=email)
    push.allowed = allowed
    push.enabled = allowed and (send or push.enabled)
    push.error = NOT_ALLOWED if send and not allowed else None
    push.updated_at = datetime.now(UTC)
    session.add(push)


# --- Pushing ---------------------------------------------------------------------------------


def push_sessions(
    session: Session,
    *,
    check: bool = False,
    http: GoogleHttp | None = None,
    now: datetime | None = None,
) -> bool:
    """Bring the Atlas calendar up to date. `check` also reads it back, to undo what was changed
    in Google. Returns False when Google could not be told everything; the reason is kept for
    the Calendars dialog and the next push goes on from there."""
    with PUSH_LOCK:
        now = _now(now)
        account, push = connected_account(session), _push(session)
        if account is None or push is None or not push.allowed:
            return True
        check = check and push.enabled
        if not check and not _changes(session, push, now):
            return True
        client = google_http(http)
        try:
            _bring_up_to_date(session, account, client, push, now, check=check)
        except _CalendarDeleted:
            session.exec(delete(CalendarPushEvent))
            push.enabled, push.calendar_id = False, None
            push.error = CALENDAR_DELETED
        except ServiceError as exc:
            push.error = RECONNECT if isinstance(exc, GoogleAuthError) else str(exc)
            session.add(push)
            session.commit()
            return False
        else:
            push.error = None
            push.sent_at = now
        session.add(push)
        session.commit()
        return True


def withdraw_upcoming(session: Session, account: GoogleAccount, client: GoogleHttp) -> None:
    """Before disconnecting: take the sessions still ahead out of Google while that is still
    possible, and stop sending. Best effort, since Atlas forgets the account either way."""
    push = _push(session)
    if push is None:
        return
    push.enabled = False
    push.error = None
    session.add(push)
    session.commit()
    if push.allowed:
        with contextlib.suppress(ServiceError, _CalendarDeleted):
            _bring_up_to_date(session, account, client, push, _now(None), check=False)
    push.allowed = False
    session.add(push)
    session.commit()


def _bring_up_to_date(
    session: Session,
    account: GoogleAccount,
    client: GoogleHttp,
    push: CalendarPush,
    now: datetime,
    *,
    check: bool,
) -> None:
    if push.calendar_id is None:
        if not push.enabled:
            return
        zone = getattr(load_settings().timezone, "key", None)
        body = {"summary": SENT_CALENDAR_NAME} | ({"timeZone": zone} if zone else {})
        made = api_send(session, account, client, "POST", "/calendars", body)
        if not made.get("id"):
            raise UpstreamError("Google did not make the Atlas calendar")
        push.calendar_id = str(made["id"])
        session.add(push)
        session.commit()
        check = False
    calendar = _Calendar(session, account, client, push.calendar_id)
    if check:
        _read_back(session, calendar, now)
    for block_id, wanted in _changes(session, push, now):
        row = session.get(CalendarPushEvent, block_id)
        if wanted is None:
            assert row is not None
            calendar.remove(row.event_id)
            session.delete(row)
            session.commit()
            continue
        if row is not None and not calendar.replace(row.event_id, wanted):
            session.delete(row)
            session.commit()
            row = None
        if row is None:
            # The id is chosen and saved before Google is asked, so an answer that gets lost
            # never leaves a second copy behind.
            row = CalendarPushEvent(block_id=block_id, event_id=f"atlas{secrets.token_hex(12)}")
            session.add(row)
            session.commit()
            calendar.insert(row.event_id, wanted)
        row.fingerprint = wanted.fingerprint
        session.add(row)
        session.commit()
    _forget_old(session, now)


def _changes(
    session: Session, push: CalendarPush, now: datetime
) -> list[tuple[int, SentSession | None]]:
    """What Google still has to be told: a session to show, or None to take one away."""
    sent = {row.block_id: row.fingerprint for row in session.exec(select(CalendarPushEvent)).all()}
    if not push.enabled and not sent:
        return []
    kept = select(CalendarPushEvent.block_id)
    rows = session.exec(
        select(TimeBlock, Task.title)
        .join(Task, col(Task.id) == col(TimeBlock.task_id))
        .where(
            or_(
                col(TimeBlock.end_at) > (now - KEEP).replace(tzinfo=None),
                col(TimeBlock.id).in_(kept),
            )
        )
        .order_by(col(TimeBlock.start_at))
    ).all()
    changes: list[tuple[int, SentSession | None]] = []
    settled: set[int] = set()
    for block, title in rows:
        assert block.id is not None
        status = TimeBlockStatus(block.status)
        if status not in (TimeBlockStatus.SCHEDULED, TimeBlockStatus.COMPLETED):
            continue
        ahead = as_utc(block.end_at) > now
        if not push.enabled:
            if not ahead:
                settled.add(block.id)
            continue
        settled.add(block.id)
        wanted = sent_session(
            title,
            as_utc(block.start_at),
            as_utc(block.end_at),
            completed=status is TimeBlockStatus.COMPLETED,
        )
        if sent.get(block.id) != wanted.fingerprint:
            changes.append((block.id, wanted))
    # Removals first: a session planned again never shows twice.
    return [(block_id, None) for block_id in sent if block_id not in settled] + changes


def _read_back(session: Session, calendar: "_Calendar", now: datetime) -> None:
    """Find what was changed in Google: an event moved or renamed is sent again, a deleted one
    is made again, and one of ours that no session has is removed. Events you added yourself to
    the Atlas calendar are left alone."""
    # A day inside KEEP, so an event is never missing here only because it is about to age out.
    since = now - KEEP + timedelta(days=1)
    found = {str(item.get("id")): item for item in calendar.events(since)}
    rows = session.exec(select(CalendarPushEvent)).all()
    for row in rows:
        item = found.pop(row.event_id, None)
        if item is not None:
            if event_fingerprint(item) != row.fingerprint:
                row.fingerprint = ""
                session.add(row)
        elif _end_of(row.fingerprint) > since:
            session.delete(row)
    session.commit()
    for event_id, item in found.items():
        if is_sent_event(item):
            calendar.remove(event_id)


def _end_of(fingerprint: str) -> datetime:
    """When a sent event ends; far ahead when it was never confirmed as sent."""
    parts = fingerprint.split("|", 2)
    return datetime.fromisoformat(parts[1]) if len(parts) == 3 else datetime.max.replace(tzinfo=UTC)


def _forget_old(session: Session, now: datetime) -> None:
    for row in session.exec(select(CalendarPushEvent)).all():
        if _end_of(row.fingerprint) <= now - KEEP:
            session.delete(row)
    session.commit()


class _Calendar:
    """The Atlas calendar in Google. A 404 may mean the event or the whole calendar is gone, so
    the calendar is asked for by itself before believing the second."""

    def __init__(
        self, session: Session, account: GoogleAccount, client: GoogleHttp, calendar_id: str
    ) -> None:
        self._google = (session, account, client)
        self._path = f"/calendars/{urllib.parse.quote(calendar_id, safe='')}"

    def insert(self, event_id: str, wanted: SentSession) -> None:
        try:
            api_send(
                *self._google, "POST", f"{self._path}/events", {"id": event_id, **wanted.event()}
            )
        except GoogleStatusError as exc:
            if exc.status == 409 and self.replace(event_id, wanted):
                return  # An earlier try had arrived after all.
            self._check_calendar(exc)
            raise

    def replace(self, event_id: str, wanted: SentSession) -> bool:
        """False when the event no longer exists."""
        try:
            api_send(*self._google, "PUT", f"{self._path}/events/{event_id}", wanted.event())
        except GoogleStatusError as exc:
            self._check_calendar(exc)
            if exc.status in GONE:
                return False
            raise
        return True

    def remove(self, event_id: str) -> None:
        try:
            api_send(*self._google, "DELETE", f"{self._path}/events/{event_id}")
        except GoogleStatusError as exc:
            self._check_calendar(exc)
            if exc.status not in GONE:
                raise

    def events(self, since: datetime) -> list[dict]:
        found: list[dict] = []
        params = {"timeMin": since.isoformat().replace("+00:00", "Z"), "maxResults": "2500"}
        while True:
            try:
                payload = api_get(*self._google, f"{self._path}/events", params)
            except GoogleStatusError as exc:
                self._check_calendar(exc)
                raise
            found.extend(payload.get("items", []))
            page = payload.get("nextPageToken")
            if not page:
                return found
            params = {**params, "pageToken": str(page)}

    def _check_calendar(self, exc: GoogleStatusError) -> None:
        if exc.status not in GONE:
            return
        try:
            api_get(*self._google, self._path, {})
        except GoogleStatusError as answer:
            if answer.status in GONE:
                raise _CalendarDeleted from exc
            raise


# --- In the background -----------------------------------------------------------------------


def push_now(session_factory: Callable[[], Session], http: GoogleHttp | None = None) -> bool:
    with session_factory() as session:
        return push_sessions(session, check=True, http=http)


class PushWorker:
    """Looks for changes every few seconds (a local query; Google is only asked when there are
    some), reads the calendar back every 15 minutes, and waits longer after each failure, unless
    a push asked for elsewhere (signing in again, the switch) got through since."""

    def __init__(
        self,
        session_factory: Callable[[], Session],
        http: GoogleHttp | None = None,
        *,
        clock: Callable[[], float] = clock.monotonic,
    ) -> None:
        self._session_factory = session_factory
        self._http = http or UrllibGoogleHttp()
        self._clock = clock
        self._failures = 0
        self._crashed = False
        self._quiet_until = 0.0
        self._checked_at: float | None = None
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name="calendar-push", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._thread.join(timeout=2)

    def look(self) -> None:
        at = self._clock()
        if load_settings().google is None:
            return
        if at < self._quiet_until and not self._cleared():
            return
        check = self._checked_at is None or at - self._checked_at >= CHECK_SECONDS
        self._crashed = False
        try:
            with self._session_factory() as session:
                sent = push_sessions(session, check=check, http=self._http)
        except Exception:
            logger.exception("sending sessions to Google Calendar failed")
            sent, self._crashed = False, True
        if sent:
            self._failures = 0
            if check:
                self._checked_at = at
            return
        self._failures += 1
        self._quiet_until = at + min(LOOK_SECONDS * 2**self._failures, MAX_WAIT_SECONDS)

    def _cleared(self) -> bool:
        if self._crashed:
            return False
        with self._session_factory() as session:
            return push_view(session).error is None

    def _run(self) -> None:
        while not self._stop.wait(LOOK_SECONDS):
            self.look()


def _push(session: Session) -> CalendarPush | None:
    return session.exec(select(CalendarPush)).first()


def _now(now: datetime | None) -> datetime:
    return as_utc(now) if now is not None else datetime.now(UTC)
