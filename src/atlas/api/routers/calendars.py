from datetime import datetime
from urllib.parse import urlencode

from fastapi import APIRouter, Request, Response
from fastapi.responses import RedirectResponse

from atlas.api.calendar_schemas import (
    CalendarEventsOut,
    CalendarOut,
    CalendarsOut,
    CalendarUpdate,
    GoogleConnect,
    GoogleConnectOut,
)
from atlas.api.deps import GoogleHttpDep, SessionDep
from atlas.services.calendars import (
    calendar_events,
    calendars_view,
    disconnect_google,
    finish_google_sign_in,
    start_google_sign_in,
    sync_calendars,
    update_calendar,
)
from atlas.services.errors import ServiceError

router = APIRouter(prefix="/calendars", tags=["calendars"])

CALLBACK_PATH = "/calendars/google/callback"
DEFAULT_RETURN = "/quests/plan"


@router.get("", response_model=CalendarsOut)
def get_calendars(session: SessionDep, request: Request) -> CalendarsOut:
    view = calendars_view(session)
    return CalendarsOut(
        configured=view.configured,
        account=view.account,
        redirect_uri=redirect_uri_for(request),
        calendars=[CalendarOut.model_validate(row) for row in view.calendars],
    )


@router.patch("/{calendar_id}", response_model=CalendarOut)
def patch_calendar(session: SessionDep, calendar_id: int, body: CalendarUpdate) -> CalendarOut:
    return CalendarOut.model_validate(update_calendar(session, calendar_id, visible=body.visible))


@router.post("/sync", response_model=CalendarsOut)
def post_sync(session: SessionDep, request: Request, http: GoogleHttpDep) -> CalendarsOut:
    view = sync_calendars(session, http=http)
    return CalendarsOut(
        configured=view.configured,
        account=view.account,
        redirect_uri=redirect_uri_for(request),
        calendars=[CalendarOut.model_validate(row) for row in view.calendars],
    )


@router.get("/events", response_model=CalendarEventsOut)
def get_events(
    session: SessionDep,
    http: GoogleHttpDep,
    start: datetime,
    end: datetime,
    refresh: bool = False,
) -> CalendarEventsOut:
    return CalendarEventsOut.model_validate(
        calendar_events(session, start=start, end=end, refresh=refresh, http=http)
    )


@router.post("/google/connect", response_model=GoogleConnectOut)
def post_connect(request: Request, body: GoogleConnect) -> GoogleConnectOut:
    url = start_google_sign_in(
        redirect_uri=redirect_uri_for(request), return_to=_safe_return(body.return_to)
    )
    return GoogleConnectOut(url=url)


@router.get("/google/callback")
def get_callback(
    session: SessionDep,
    http: GoogleHttpDep,
    state: str = "",
    code: str | None = None,
    error: str | None = None,
) -> RedirectResponse:
    """Where Google sends the browser back. Always redirects into the SPA, with
    `?calendar=connected` or `?calendar=error&reason=…`, so the page can say what happened."""
    if error or not code:
        return _back(DEFAULT_RETURN, calendar="error", reason=error or "no code from Google")
    try:
        return_to = finish_google_sign_in(session, code=code, state=state, http=http)
    except ServiceError as exc:
        return _back(DEFAULT_RETURN, calendar="error", reason=str(exc))
    return _back(return_to, calendar="connected")


@router.delete("/google", status_code=204)
def delete_google(session: SessionDep, http: GoogleHttpDep) -> Response:
    disconnect_google(session, http=http)
    return Response(status_code=204)


def redirect_uri_for(request: Request) -> str:
    """The callback at the address the browser used. Google accepts `http://` only for
    `localhost`, so 127.0.0.1 is spelled that way (register this exact URI on the client)."""
    base = request.base_url
    host = "localhost" if base.hostname in {"127.0.0.1", "::1"} else base.hostname
    netloc = f"{host}:{base.port}" if base.port else str(host)
    return f"{base.scheme}://{netloc}{CALLBACK_PATH}"


def _safe_return(raw: str) -> str:
    """Only a path in this app: never another site (no open redirect)."""
    if raw.startswith("/") and not raw.startswith("//") and "\\" not in raw:
        return raw.split("?", 1)[0].split("#", 1)[0]
    return DEFAULT_RETURN


def _back(path: str, **query: str) -> RedirectResponse:
    return RedirectResponse(f"{path}?{urlencode(query)}", status_code=303)
