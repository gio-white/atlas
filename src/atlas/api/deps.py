import asyncio
from collections.abc import AsyncIterator, Iterator
from typing import Annotated

from fastapi import Depends, Request
from sqlmodel import Session

from atlas.services import http_get_text
from atlas.services.google_api import GoogleHttp, UrllibGoogleHttp
from atlas.services.library_lookup import Fetch


def get_session(request: Request) -> Iterator[Session]:
    with request.app.state.session_factory() as session:
        yield session


# Closed as soon as the route has its answer, not after the background tasks: a task that waits
# (a capture behind another, a slow Google) would otherwise keep the request's connection, and
# enough of them left none for the next request.
SessionDep = Annotated[Session, Depends(get_session, scope="function")]

# Computed views are pure Python work, so under the GIL views run side by side only slow each
# other down: Home's thirteen requests at once took ~2.5x their summed time. Taking turns, each
# finishes sooner and the page fills faster. An asyncio lock, so a request waiting its turn
# holds no worker thread; writes and calls to outside services never wait on it.
_COMPUTE_TURN = asyncio.Lock()


async def compute_turn() -> AsyncIterator[None]:
    async with _COMPUTE_TURN:
        yield


ComputeTurn = Depends(compute_turn)


def get_link_fetch() -> Fetch:
    return http_get_text


LinkFetchDep = Annotated[Fetch, Depends(get_link_fetch)]


def get_google_http() -> GoogleHttp:
    return UrllibGoogleHttp()


GoogleHttpDep = Annotated[GoogleHttp, Depends(get_google_http)]
