"""Talking to Google: the HTTP calls, their errors, and a valid access token for the connected
account. What is asked and what is done with the answers is in `calendars` and `calendar_push`."""

import http.client
import json
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol

from sqlmodel import Session, col, select

from atlas.db.models import GoogleAccount
from atlas.domain.calendars import GOOGLE_API, GOOGLE_TOKEN_URL
from atlas.domain.instants import as_utc
from atlas.services.errors import ConflictError, UpstreamError
from atlas.settings import GoogleClient, load_settings

FETCH_TIMEOUT_SECONDS = 10
NOT_CONFIGURED = (
    "Google Calendar is not set up: set ATLAS_GOOGLE_CLIENT_ID and ATLAS_GOOGLE_CLIENT_SECRET "
    "and restart Atlas"
)
RECONNECT = "Google sign-in has expired or was revoked. Reconnect Google Calendar."


class GoogleHttp(Protocol):
    """The calls Atlas makes to Google. Tests pass a fake; `UrllibGoogleHttp` is real."""

    def post_form(self, url: str, data: dict[str, str]) -> dict[str, Any]: ...

    def get_json(self, url: str, params: dict[str, str], token: str) -> dict[str, Any]: ...

    def send_json(
        self, method: str, url: str, body: dict[str, Any] | None, token: str
    ) -> dict[str, Any]: ...


class GoogleAuthError(UpstreamError):
    """Google refused the token (401, or `invalid_grant` on refresh)."""


class GoogleStatusError(UpstreamError):
    """Google answered with an error status, kept so a caller can tell gone from busy."""

    def __init__(self, status: int, detail: str = "") -> None:
        super().__init__(f"Google answered {status}{f': {detail}' if detail else ''}")
        self.status = status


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

    def send_json(
        self, method: str, url: str, body: dict[str, Any] | None, token: str
    ) -> dict[str, Any]:
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(url, data=data, method=method)
        request.add_header("Authorization", f"Bearer {token}")
        if data is not None:
            request.add_header("Content-Type", "application/json")
        return _send(request)


def _send(request: urllib.request.Request) -> dict[str, Any]:
    try:
        with urllib.request.urlopen(request, timeout=FETCH_TIMEOUT_SECONDS) as response:
            raw = response.read()
    except urllib.error.HTTPError as exc:
        detail = _error_detail(exc)
        if exc.code == 401 or detail == "invalid_grant":
            raise GoogleAuthError(RECONNECT) from exc
        raise GoogleStatusError(exc.code, detail) from exc
    except (urllib.error.URLError, http.client.HTTPException, OSError, ValueError) as exc:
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


def api_get(
    session: Session,
    account: GoogleAccount,
    client: GoogleHttp,
    path: str,
    params: dict[str, str],
) -> dict[str, Any]:
    """GET a Calendar API path."""
    return _with_token(
        session,
        account,
        client,
        lambda token: client.get_json(f"{GOOGLE_API}{path}", params, token),
    )


def api_send(
    session: Session,
    account: GoogleAccount,
    client: GoogleHttp,
    method: str,
    path: str,
    body: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """POST, PUT, or DELETE a Calendar API path."""
    return _with_token(
        session,
        account,
        client,
        lambda token: client.send_json(method, f"{GOOGLE_API}{path}", body, token),
    )


def _with_token(
    session: Session,
    account: GoogleAccount,
    client: GoogleHttp,
    call: Callable[[str], dict[str, Any]],
) -> dict[str, Any]:
    """Call with a fresh access token, refreshing once on a 401."""
    try:
        return call(_access_token(session, account, client))
    except GoogleAuthError:
        return call(_access_token(session, account, client, force=True))


def _access_token(
    session: Session, account: GoogleAccount, client: GoogleHttp, *, force: bool = False
) -> str:
    expires = None if account.access_expires_at is None else as_utc(account.access_expires_at)
    fresh = expires is not None and expires - timedelta(minutes=1) > datetime.now(UTC)
    if account.access_token and fresh and not force:
        return account.access_token
    google = oauth_client()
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
    account.access_expires_at = token_expiry(tokens)
    account.updated_at = datetime.now(UTC)
    session.add(account)
    session.commit()
    session.refresh(account)
    return account.access_token


def oauth_client() -> GoogleClient:
    google = load_settings().google
    if google is None:
        raise ConflictError(NOT_CONFIGURED)
    return google


def google_http(http: GoogleHttp | None) -> GoogleHttp:
    return http if http is not None else UrllibGoogleHttp()


def connected_account(session: Session) -> GoogleAccount | None:
    return session.exec(select(GoogleAccount).order_by(col(GoogleAccount.id))).first()


def token_expiry(tokens: dict[str, Any]) -> datetime | None:
    seconds = tokens.get("expires_in")
    if not isinstance(seconds, int | float):
        return None
    return datetime.now(UTC) + timedelta(seconds=float(seconds))
