import base64
import hashlib
import re
from collections.abc import Awaitable, Callable
from pathlib import Path

from fastapi import FastAPI
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import FileResponse, HTMLResponse, Response
from starlette.types import ASGIApp

VITE_ORIGINS = (
    "http://127.0.0.1:5173",
    "http://localhost:5173",
)

_REPO_ROOT = Path(__file__).resolve().parents[3]

# SPA pages whose path is also a GET API route. A browser navigation (reload, typed URL) to
# one of these must get the page, not the JSON the route returns; fetches still reach the API.
SPA_PATHS_SHADOWED_BY_API = re.compile(
    r"^/(journal|habits(/week|/challenges)?|side-quests(/\d+)?)/?$"
)


def resolve_spa_dir(candidates: list[Path] | None = None) -> Path | None:
    paths = candidates or [
        Path.cwd() / "web" / "dist",
        _REPO_ROOT / "web" / "dist",
    ]
    for candidate in paths:
        if (candidate / "index.html").is_file():
            return candidate
    return None


class SpaFallbackMiddleware(BaseHTTPMiddleware):
    """Serve `web/dist` for GET 404s so UI routes do not steal API paths."""

    def __init__(self, app: ASGIApp, dist: Path) -> None:
        super().__init__(app)
        self.dist = dist.resolve()

    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        index = self.dist / "index.html"
        shadowed = request.method == "GET" and SPA_PATHS_SHADOWED_BY_API.match(request.url.path)
        if shadowed and _is_document_request(request) and index.is_file():
            return _shared_path(_page(index))
        response = await call_next(request)
        if shadowed:
            # The page and the API answer the same URL: without these the browser can hand the
            # cached page to the page's own fetch of that URL (and the JSON to a reload).
            _shared_path(response)
        if request.method != "GET" or response.status_code != 404:
            return response
        # An API route matched and answered 404 (e.g. an unknown id): that answer stands. Only
        # paths no route claims fall back to the SPA. Routing records the match in the scope.
        if "endpoint" in request.scope:
            return response
        relative = request.url.path.lstrip("/")
        try:
            target = (self.dist / relative).resolve()
            target.relative_to(self.dist)
            found = bool(relative) and target.is_file()
        except (ValueError, OSError):  # outside the folder, or not a name a file can have
            return response
        if found and target != index:
            return _file(target, forever=relative.startswith("assets/"))
        if index.is_file():
            return _page(index)
        return response


_INLINE_SCRIPT = re.compile(r"<script>(.*?)</script>", re.DOTALL)


def _page(index: Path) -> Response:
    """The SPA's page, with a policy that lets it run only the scripts Atlas was built with. Text
    from outside (a title found at a link, a calendar event) that ever got into the page as code
    would not run, nor could it send anything to another site."""
    # Bytes, not text mode: the hash has to be of exactly what the browser reads.
    html = index.read_bytes().decode("utf-8")
    response = HTMLResponse(html)
    response.headers["Content-Security-Policy"] = page_policy(html)
    response.headers["Cache-Control"] = "no-cache"
    return response


def page_policy(html: str) -> str:
    inline = [
        f"'sha256-{base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()}'"
        for script in _INLINE_SCRIPT.findall(html)
    ]
    return "; ".join(
        (
            "default-src 'self'",
            f"script-src {' '.join(["'self'", *inline])}",
            # React and the animations set styles on elements.
            "style-src 'self' 'unsafe-inline'",
            # Library posters come from the sites they were found on; blob: is a chosen picture.
            "img-src 'self' data: blob: https: http:",
            "media-src 'self' blob:",
            "font-src 'self' data:",
            "connect-src 'self'",
            "object-src 'none'",
            "base-uri 'none'",
            "form-action 'self'",
            "frame-ancestors 'none'",
        )
    )


def _file(path: Path, *, forever: bool) -> Response:
    """A built file. Those in `assets/` carry a hash of their content in their name, so a browser
    can keep them for good; anything else is checked for a newer version on each load."""
    response = FileResponse(path)
    response.headers["Cache-Control"] = (
        "public, max-age=31536000, immutable" if forever else "no-cache"
    )
    return response


def _shared_path(response: Response) -> Response:
    response.headers["Vary"] = "Accept, Sec-Fetch-Dest"
    response.headers["Cache-Control"] = "no-cache"
    return response


def _is_document_request(request: Request) -> bool:
    if request.headers.get("sec-fetch-dest") == "document":
        return True
    return "text/html" in request.headers.get("accept", "")


def mount_spa(app: FastAPI, dist: Path) -> None:
    app.add_middleware(SpaFallbackMiddleware, dist=dist)
