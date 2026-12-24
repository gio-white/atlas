from collections.abc import AsyncIterator
from tempfile import TemporaryFile
from typing import IO, Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool

from atlas.api.deps import SessionDep
from atlas.api.phone_schemas import (
    DeliveryOut,
    HistoryOut,
    NewPhoneKeyOut,
    PhoneKeyCreate,
    PhoneStatusOut,
)
from atlas.services.phone import (
    create_phone_key,
    delete_other_data,
    delete_phone_key,
    import_health_history,
    phone_status,
    receive_delivery,
    use_phone_key,
)

DELIVERY_LIMIT = 20 * 1024 * 1024
HISTORY_LIMIT = 4 * 1024 * 1024 * 1024

router = APIRouter(prefix="/phone", tags=["phone"])


def require_phone_key(request: Request, session: SessionDep) -> None:
    scheme, _, key = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not use_phone_key(session, key.strip()):
        raise HTTPException(401, "this needs a phone key", {"WWW-Authenticate": "Bearer"})


async def delivery_body(
    request: Request, _key: Annotated[None, Depends(require_phone_key)]
) -> bytes:
    """The body as sent, whatever its content type says: Shortcuts sends JSON text as a file.
    Read only once the key has been accepted."""
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > DELIVERY_LIMIT:
            raise HTTPException(413, "the delivery is too large; send fewer days at a time")
    return bytes(body)


async def history_file(request: Request) -> AsyncIterator[IO[bytes]]:
    """The export as a temporary file: it can be far larger than memory should hold."""
    with TemporaryFile() as file:
        size = 0
        async for chunk in request.stream():
            size += len(chunk)
            if size > HISTORY_LIMIT:
                raise HTTPException(413, "the file is too large")
            await run_in_threadpool(file.write, chunk)
        file.seek(0)
        yield file


@router.post("/deliveries", response_model=DeliveryOut)
def post_delivery(
    session: SessionDep, body: Annotated[bytes, Depends(delivery_body)]
) -> DeliveryOut:
    return DeliveryOut.model_validate(receive_delivery(session, body))


@router.get("", response_model=PhoneStatusOut)
def get_phone(session: SessionDep) -> PhoneStatusOut:
    return PhoneStatusOut.model_validate(phone_status(session))


@router.post("/keys", response_model=NewPhoneKeyOut, status_code=201)
def post_key(session: SessionDep, body: PhoneKeyCreate) -> NewPhoneKeyOut:
    return NewPhoneKeyOut.model_validate(create_phone_key(session, body.name))


@router.delete("/keys/{key_id}", status_code=204)
def remove_key(session: SessionDep, key_id: int) -> None:
    delete_phone_key(session, key_id)


@router.post("/history", response_model=HistoryOut)
def post_history(
    session: SessionDep, file: Annotated[IO[bytes], Depends(history_file)], save: bool = False
) -> HistoryOut:
    return HistoryOut.model_validate(import_health_history(session, file, save=save))


@router.delete("/other-data", status_code=204)
def remove_other_data(session: SessionDep) -> None:
    delete_other_data(session)
