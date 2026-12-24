from urllib.parse import urlencode

from fastapi import APIRouter, BackgroundTasks, Request, Response
from fastapi.responses import RedirectResponse

from atlas.api.calendar_schemas import (
    CalendarEventsOut,
    CalendarOut,
    CalendarPushOut,
    CalendarPushUpdate,
    CalendarsOut,
    CalendarUpdate,
    GoogleConnect,
    GoogleConnectOut,
)
from atlas.api.days import Moment
from atlas.api.deps import GoogleHttpDep, SessionDep
from atlas.services.calendar_push import push_now, sends_sessions, set_sending
from atlas.services.calendars import (
    CalendarsView,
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
    return _calendars_out(calendars_view(session), request)


@router.patch("/{calendar_id}", response_model=CalendarOut)
def patch_calendar(session: SessionDep, calendar_id: int, body: CalendarUpdate) -> CalendarOut:
    return CalendarOut.model_validate(update_calendar(session, calendar_id, visible=body.visible))


@router.post("/sync", response_model=CalendarsOut)
def post_sync(session: SessionDep, request: Request, http: GoogleHttpDep) -> CalendarsOut:
    return _calendars_out(sync_calendars(session, http=http), request)


@router.get("/events", response_model=CalendarEventsOut)
def get_events(
    session: SessionDep,
    http: GoogleHttpDep,
    start: Moment,
    end: Moment,
    refresh: bool = False,
) -> CalendarEventsOut:
    return CalendarEventsOut.model_validate(
        calendar_events(session, start=start, end=end, refresh=refresh, http=http)
    )


@router.post("/google/connect", response_model=GoogleConnectOut)
def post_connect(session: SessionDep, request: Request, body: GoogleConnect) -> GoogleConnectOut:
    url = start_google_sign_in(
        redirect_uri=redirect_uri_for(request),
        return_to=_safe_return(body.return_to),
        send=body.send_sessions or sends_sessions(session),
    )
    return GoogleConnectOut(url=url)


@router.get("/google/callback")
def get_callback(
    session: SessionDep,
    http: GoogleHttpDep,
    request: Request,
    tasks: BackgroundTasks,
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
    # A response of our own does not carry the injected tasks, so they are attached by hand.
    tasks.add_task(push_now, request.app.state.session_factory, http)
    answer = _back(return_to, calendar="connected")
    answer.background = tasks
    return answer


@router.put("/google/sessions", response_model=CalendarsOut)
def put_sending(
    session: SessionDep,
    http: GoogleHttpDep,
    request: Request,
    tasks: BackgroundTasks,
    body: CalendarPushUpdate,
) -> CalendarsOut:
    """Turn sending sessions on or off. Google is told right after the answer."""
    set_sending(session, enabled=body.enabled)
    tasks.add_task(push_now, request.app.state.session_factory, http)
    return _calendars_out(calendars_view(session), request)


@router.delete("/google", status_code=204)
def delete_google(session: SessionDep, http: GoogleHttpDep) -> Response:
    disconnect_google(session, http=http)
    return Response(status_code=204)


def _calendars_out(view: CalendarsView, request: Request) -> CalendarsOut:
    return CalendarsOut(
        configured=view.configured,
        account=view.account,
        redirect_uri=redirect_uri_for(request),
        calendars=[CalendarOut.model_validate(row) for row in view.calendars],
        sessions=CalendarPushOut.model_validate(view.sessions),
    )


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
