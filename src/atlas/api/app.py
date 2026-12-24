import gc
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from sqlmodel import Session

from atlas.api.errors import register_exception_handlers
from atlas.api.guard import GuardMiddleware
from atlas.api.routers import (
    calendars_router,
    captures_router,
    challenges_router,
    entries_router,
    freezes_router,
    habits_router,
    home_router,
    journal_router,
    library_router,
    metrics_router,
    notes_router,
    phone_router,
    port_router,
    quest_views_router,
    quests_router,
    screen_router,
    sleep_router,
    time_blocks_router,
    views_router,
)
from atlas.api.spa import VITE_ORIGINS, mount_spa, resolve_spa_dir
from atlas.db import init_db, make_session_factory
from atlas.services.calendar_push import PushWorker
from atlas.services.capture import options_from_settings, resume_interrupted
from atlas.settings import load_settings

UVICORN_HOST = "127.0.0.1"
UVICORN_PORT = 8000


# How many new objects between two sweeps for unreachable ones. Python's default (700) makes a
# year of rows, all still in use, trigger many sweeps in one answer, each finding nothing.
GC_THRESHOLDS = (50_000, 20, 50)


def settle_garbage_collector() -> None:
    """Leave what the app loaded at start out of later sweeps, and sweep less often. Memory is
    still freed as soon as nothing refers to it; sweeps only find objects that refer in circles."""
    gc.collect()
    gc.freeze()
    gc.set_threshold(*GC_THRESHOLDS)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = load_settings()
    engine = init_db(settings.db_path)
    app.state.session_factory = make_session_factory(engine)
    resume_interrupted(app.state.session_factory, options_from_settings())
    worker = PushWorker(app.state.session_factory)
    worker.start()
    settle_garbage_collector()
    try:
        yield
    finally:
        worker.stop()


def create_app(
    *,
    session_factory: Callable[[], Session] | None = None,
    spa_dir: Path | None = None,
) -> FastAPI:
    settings = load_settings()
    # The interactive pages load their scripts from a public CDN, and a script on this address can
    # read and change everything, so they are there only when asked for.
    app = FastAPI(
        title="Atlas",
        description="Personal life-tracking backend",
        lifespan=None if session_factory is not None else lifespan,
        docs_url="/docs" if settings.api_docs else None,
        redoc_url="/redoc" if settings.api_docs else None,
    )
    if session_factory is not None:
        app.state.session_factory = session_factory
    register_exception_handlers(app)
    app.include_router(entries_router)
    app.include_router(library_router)
    app.include_router(metrics_router)
    app.include_router(habits_router)
    app.include_router(freezes_router)
    app.include_router(home_router)
    app.include_router(views_router)
    app.include_router(screen_router)
    app.include_router(sleep_router)
    app.include_router(quests_router)
    app.include_router(time_blocks_router)
    app.include_router(quest_views_router)
    app.include_router(journal_router)
    app.include_router(phone_router)
    app.include_router(port_router)
    app.include_router(calendars_router)
    app.include_router(challenges_router)
    app.include_router(captures_router)
    app.include_router(notes_router)
    if spa_dir is not None:
        mount_spa(app, spa_dir)
    # Text shrinks to about a quarter, which matters over Tailscale on a phone.
    app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=6)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(VITE_ORIGINS),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    # Added last, so it runs first: a refused request reaches nothing else.
    app.add_middleware(
        GuardMiddleware, allowed_hosts=settings.allowed_hosts, allowed_origins=VITE_ORIGINS
    )
    return app


app = create_app(spa_dir=resolve_spa_dir())


def main() -> None:
    uvicorn.run(app, host=UVICORN_HOST, port=UVICORN_PORT)


if __name__ == "__main__":
    main()
