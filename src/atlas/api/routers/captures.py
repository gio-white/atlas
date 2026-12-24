from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Request, Response, UploadFile

from atlas.api.capture_schemas import (
    CaptureCreate,
    CaptureItemUpdate,
    CaptureOut,
    CaptureRetry,
    WaitingOut,
)
from atlas.api.days import Day
from atlas.api.deps import SessionDep
from atlas.services.capture import (
    CaptureOptions,
    approve_all,
    approve_item,
    create_capture,
    create_voice_capture,
    discard_capture,
    discard_item,
    get_capture,
    get_recording,
    list_captures,
    options_from_settings,
    retry_capture,
    run_capture,
    run_waiting_recordings,
    undo_item,
    update_item,
    waiting_recordings,
    warm_models,
)


def get_capture_options() -> CaptureOptions:
    return options_from_settings()


OptionsDep = Annotated[CaptureOptions, Depends(get_capture_options)]

router = APIRouter(tags=["capture"])


@router.get("/captures", response_model=list[CaptureOut])
def get_captures(session: SessionDep, include_done: bool = False) -> list[CaptureOut]:
    views = list_captures(session, open_only=not include_done)
    return [CaptureOut.model_validate(view) for view in views]


@router.post("/captures", response_model=CaptureOut, status_code=201)
def post_capture(
    session: SessionDep,
    body: CaptureCreate,
    request: Request,
    tasks: BackgroundTasks,
    options: OptionsDep,
) -> CaptureOut:
    view = create_capture(session, body.text, occurred_on=body.occurred_on)
    tasks.add_task(run_capture, request.app.state.session_factory, view.id, options)
    return CaptureOut.model_validate(view)


@router.post("/captures/voice", response_model=CaptureOut, status_code=201)
async def post_voice_capture(
    session: SessionDep,
    request: Request,
    tasks: BackgroundTasks,
    options: OptionsDep,
    file: Annotated[UploadFile, File()],
    seconds: Annotated[float | None, Form()] = None,
    occurred_on: Annotated[Day | None, Form()] = None,
) -> CaptureOut:
    audio = await file.read()
    view = create_voice_capture(
        session, audio, file.content_type, seconds=seconds, occurred_on=occurred_on
    )
    tasks.add_task(run_capture, request.app.state.session_factory, view.id, options)
    return CaptureOut.model_validate(view)


@router.post("/captures/warm", status_code=204)
def post_warm(request: Request, tasks: BackgroundTasks, options: OptionsDep) -> None:
    """Sent when you start speaking: the local models load while you talk."""
    tasks.add_task(warm_models, request.app.state.session_factory, options)


@router.post("/captures/convert-waiting", response_model=WaitingOut)
def post_convert_waiting(
    session: SessionDep, request: Request, tasks: BackgroundTasks, options: OptionsDep
) -> WaitingOut:
    ids = waiting_recordings(session)
    for capture_id in ids:
        retry_capture(session, capture_id)
    if ids:
        tasks.add_task(run_waiting_recordings, request.app.state.session_factory, ids, options)
    return WaitingOut(converting=len(ids))


@router.get("/captures/{capture_id}/audio")
def get_capture_audio(session: SessionDep, capture_id: int) -> Response:
    audio, media_type = get_recording(session, capture_id)
    return Response(content=audio, media_type=media_type)


@router.get("/captures/{capture_id}", response_model=CaptureOut)
def get_one_capture(session: SessionDep, capture_id: int) -> CaptureOut:
    return CaptureOut.model_validate(get_capture(session, capture_id))


@router.post("/captures/{capture_id}/retry", response_model=CaptureOut)
def post_retry(
    session: SessionDep,
    capture_id: int,
    body: CaptureRetry,
    request: Request,
    tasks: BackgroundTasks,
    options: OptionsDep,
) -> CaptureOut:
    view = retry_capture(session, capture_id, body.text)
    tasks.add_task(run_capture, request.app.state.session_factory, view.id, options)
    return CaptureOut.model_validate(view)


@router.post("/captures/{capture_id}/approve-all", response_model=CaptureOut)
def post_approve_all(session: SessionDep, capture_id: int, options: OptionsDep) -> CaptureOut:
    return CaptureOut.model_validate(approve_all(session, capture_id, options))


@router.post("/captures/{capture_id}/discard", response_model=CaptureOut)
def post_discard_capture(session: SessionDep, capture_id: int) -> CaptureOut:
    return CaptureOut.model_validate(discard_capture(session, capture_id))


@router.patch("/capture-items/{item_id}", response_model=CaptureOut)
def patch_item(session: SessionDep, item_id: int, body: CaptureItemUpdate) -> CaptureOut:
    fields = body.model_dump(exclude_unset=True)
    return CaptureOut.model_validate(update_item(session, item_id, fields))


@router.post("/capture-items/{item_id}/approve", response_model=CaptureOut)
def post_approve(session: SessionDep, item_id: int, options: OptionsDep) -> CaptureOut:
    return CaptureOut.model_validate(approve_item(session, item_id, options))


@router.post("/capture-items/{item_id}/discard", response_model=CaptureOut)
def post_discard(session: SessionDep, item_id: int) -> CaptureOut:
    return CaptureOut.model_validate(discard_item(session, item_id))


@router.post("/capture-items/{item_id}/undo", response_model=CaptureOut)
def post_undo(session: SessionDep, item_id: int) -> CaptureOut:
    return CaptureOut.model_validate(undo_item(session, item_id))
