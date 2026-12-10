from fastapi import APIRouter, Response

from atlas.api.capture_schemas import NoteCreate, NoteOut, NoteUpdate
from atlas.api.deps import SessionDep
from atlas.domain.capture import PlaceKind
from atlas.services.notes import create_note, delete_note, list_notes, update_note

router = APIRouter(prefix="/notes", tags=["notes"])


@router.get("", response_model=list[NoteOut])
def get_notes(
    session: SessionDep,
    linked: bool | None = None,
    link_kind: PlaceKind | None = None,
    link_id: int | None = None,
) -> list[NoteOut]:
    views = list_notes(session, linked=linked, link_kind=link_kind, link_id=link_id)
    return [NoteOut.model_validate(view) for view in views]


@router.post("", response_model=NoteOut, status_code=201)
def post_note(session: SessionDep, body: NoteCreate) -> NoteOut:
    view = create_note(
        session,
        body.text,
        occurred_on=body.occurred_on,
        link_kind=body.link_kind,
        link_id=body.link_id,
    )
    return NoteOut.model_validate(view)


@router.patch("/{note_id}", response_model=NoteOut)
def patch_note(session: SessionDep, note_id: int, body: NoteUpdate) -> NoteOut:
    return NoteOut.model_validate(
        update_note(session, note_id, body.model_dump(exclude_unset=True))
    )


@router.delete("/{note_id}", status_code=204)
def remove_note(session: SessionDep, note_id: int) -> Response:
    delete_note(session, note_id)
    return Response(status_code=204)
