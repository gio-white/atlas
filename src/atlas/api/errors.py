from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from atlas.services import (
    AlreadyExistsError,
    ConflictError,
    NotFoundError,
    UpstreamError,
    ValidationError,
)
from atlas.services.errors import CHANGED_MEANWHILE


def register_exception_handlers(app: FastAPI) -> None:
    app.add_exception_handler(NotFoundError, _json_error(404))
    app.add_exception_handler(AlreadyExistsError, _json_error(409))
    app.add_exception_handler(ConflictError, _json_error(409))
    app.add_exception_handler(ValidationError, _json_error(400))
    app.add_exception_handler(UpstreamError, _json_error(502))
    app.add_exception_handler(OverflowError, _number_too_large)
    for changed in CHANGED_MEANWHILE:
        app.add_exception_handler(changed, _changed_meanwhile)


async def _changed_meanwhile(_request: Request, _exc: Exception) -> JSONResponse:
    detail = "this changed somewhere else in the meantime; reload and try again"
    return JSONResponse(status_code=409, content={"detail": detail})


async def _number_too_large(_request: Request, _exc: Exception) -> JSONResponse:
    """A whole number past what the database can hold, usually an id that cannot exist."""
    return JSONResponse(status_code=400, content={"detail": "a number is too large"})


def _json_error(status_code: int):
    async def handler(_request: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(status_code=status_code, content={"detail": str(exc)})

    return handler
