"""Who may talk to Atlas. There is no login: what keeps your data yours is that only this
computer (and your own private network) can reach the server. A web page you visit runs on this
computer too, so every request is checked before anything else sees it:

- `Host` must be a name Atlas goes by. A page can point its own name at 127.0.0.1 and then read
  Atlas as if it were its own site; the name in `Host` gives it away.
- A request that changes something must come from Atlas's own page (or from a program, which
  sends no `Origin`). Browsers let any page send some writes without asking first.
"""

import ipaddress
import json
from collections.abc import Iterable
from urllib.parse import SplitResult, urlsplit

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
# Tailscale's names always lead to a device on a tailnet, never to 127.0.0.1.
TAILNET_SUFFIX = ".ts.net"
_DEFAULT_PORTS = {"http": 80, "https": 443}

# Sent with every answer.
SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
}


class GuardMiddleware:
    def __init__(
        self, app: ASGIApp, *, allowed_hosts: Iterable[str] = (), allowed_origins: Iterable[str]
    ) -> None:
        self.app = app
        self._hosts = frozenset(host.lower() for host in allowed_hosts)
        self._origins = frozenset(allowed_origins)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                for name, value in SECURITY_HEADERS.items():
                    headers.setdefault(name, value)
            await send(message)

        refusal = self._refusal(scope["method"], Headers(scope=scope))
        if refusal is None:
            await self.app(scope, receive, send_with_headers)
            return
        body = json.dumps({"detail": refusal}).encode()
        await send_with_headers(
            {
                "type": "http.response.start",
                "status": 403,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(body)).encode()),
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})

    def _refusal(self, method: str, headers: Headers) -> str | None:
        host = _split(f"//{headers.get('host', '')}")
        if host is None or not self._is_atlas(host.hostname):
            return (
                "Atlas does not answer to this address. If it is yours, add its name to "
                "ATLAS_ALLOWED_HOSTS and restart Atlas."
            )
        if method in SAFE_METHODS:
            return None
        origin = headers.get("origin")
        if origin is None:
            from_elsewhere = headers.get("sec-fetch-site") in {"cross-site", "same-site"}
        else:
            from_elsewhere = origin not in self._origins and not _same_site(origin, host)
        return "Only Atlas's own page can change your data." if from_elsewhere else None

    def _is_atlas(self, name: str | None) -> bool:
        if not name:
            return False
        if name == "localhost" or name in self._hosts or name.endswith(TAILNET_SUFFIX):
            return True
        try:
            # An address typed as numbers cannot be pointed anywhere else.
            ipaddress.ip_address(name)
        except ValueError:
            return False
        return True


def _same_site(origin: str, host: SplitResult) -> bool:
    """Whether the page's address is the one the request went to. The scheme is left out:
    `tailscale serve` takes https and passes plain http on."""
    page = _split(origin)
    if page is None or page.hostname is None or page.scheme not in _DEFAULT_PORTS:
        return False
    default = _DEFAULT_PORTS[page.scheme]
    return (page.hostname, page.port or default) == (host.hostname, host.port or default)


def _split(address: str) -> SplitResult | None:
    try:
        parts = urlsplit(address)
        _ = parts.port  # reading it is what checks it
    except ValueError:
        return None
    return parts
