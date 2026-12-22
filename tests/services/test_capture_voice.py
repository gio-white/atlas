from datetime import date

import pytest

from atlas.db.models import Capture
from atlas.domain.capture import CaptureSource, CaptureStatus, ItemKind
from atlas.services import NotFoundError, ValidationError
from atlas.services.capture import (
    NO_SPEECH_SERVER,
    CaptureOptions,
    create_voice_capture,
    discard_capture,
    get_capture,
    get_recording,
    list_captures,
    resume_interrupted,
    retry_capture,
    run_capture,
    transcribe_capture,
    waiting_recordings,
)
from atlas.services.capture_speech import SpeechError, http_post_audio, transcribe
from atlas.settings import SpeechServer

TODAY = date(2026, 12, 10)
SERVER = SpeechServer(url="http://127.0.0.1:8090", name="parakeet")
WAV = b"RIFF....WAVEfmt fake"


@pytest.fixture
def factory(session):
    return lambda: session


def heard(text, language=None):
    calls = []

    def transport(url, fields, audio, audio_type, timeout):
        calls.append((url, fields, audio, audio_type))
        return {"text": text, "language": language}

    return transport, calls


def down(url, fields, audio, audio_type, timeout):
    raise SpeechError("could not reach the speech server: refused")


def record(session):
    return create_voice_capture(session, WAV, "audio/wav", seconds=4.24, occurred_on=TODAY)


def test_recording_waits_as_recorded(session):
    view = record(session)
    assert view.source is CaptureSource.VOICE
    assert view.status is CaptureStatus.RECORDED
    assert view.has_audio and view.audio_seconds == 4.2
    assert view.needs_review
    assert get_recording(session, view.id) == (WAV, "audio/wav")


@pytest.mark.parametrize(
    ("audio", "kind", "message"),
    [(b"", "audio/wav", "empty"), (WAV, "text/plain", "audio file")],
)
def test_recording_is_checked(session, audio, kind, message):
    with pytest.raises(ValidationError, match=message):
        create_voice_capture(session, audio, kind)


def test_transcribe_then_split_drops_the_audio(session, factory):
    view = record(session)
    transport, calls = heard("  buy   milk tomorrow ", "en")
    options = CaptureOptions(today=TODAY, speech=SERVER, speech_transport=transport)
    run_capture(factory, view.id, options)
    done = get_capture(session, view.id)
    assert done.status is CaptureStatus.READY
    assert done.transcript_raw == "buy milk tomorrow"
    assert done.language == "en"
    assert not done.has_audio
    assert [item.kind for item in done.items] == [ItemKind.TASK]
    assert calls[0][0] == "http://127.0.0.1:8090/v1/audio/transcriptions"
    assert calls[0][1]["model"] == "parakeet"
    with pytest.raises(NotFoundError):
        get_recording(session, view.id)


def test_no_speech_server_keeps_the_recording(session):
    view = record(session)
    kept = transcribe_capture(session, view.id, CaptureOptions(today=TODAY))
    assert kept.status is CaptureStatus.RECORDED
    assert kept.error == NO_SPEECH_SERVER
    assert kept.has_audio
    assert waiting_recordings(session) == [view.id]


def test_server_down_keeps_the_recording_then_converts_later(session, factory):
    view = record(session)
    options = CaptureOptions(today=TODAY, speech=SERVER, speech_transport=down)
    run_capture(factory, view.id, options)
    kept = get_capture(session, view.id)
    assert kept.status is CaptureStatus.RECORDED
    assert kept.error is not None and kept.error.startswith("The speech server isn't answering")
    assert kept.has_audio

    transport, _ = heard("Nota: chiamare Marco")
    retried = retry_capture(session, view.id)
    assert retried.status is CaptureStatus.RECORDED
    run_capture(
        factory, view.id, CaptureOptions(today=TODAY, speech=SERVER, speech_transport=transport)
    )
    done = get_capture(session, view.id)
    assert done.status is CaptureStatus.READY
    assert done.items[0].kind is ItemKind.NOTE
    assert waiting_recordings(session) == []


def test_silence_keeps_the_recording(session):
    view = record(session)
    transport, _ = heard("   ")
    kept = transcribe_capture(
        session, view.id, CaptureOptions(speech=SERVER, speech_transport=transport)
    )
    assert kept.status is CaptureStatus.RECORDED
    assert kept.error == (
        "The speech server heard nothing in this recording, so the recording is kept."
    )


def test_typed_text_replaces_a_recording(session):
    view = record(session)
    typed = retry_capture(session, view.id, "call the bank")
    assert typed.status is CaptureStatus.PARSING
    assert typed.transcript_raw == "call the bank"
    assert not typed.has_audio


def test_transcribe_rejects_a_bad_answer():
    def empty(url, fields, audio, audio_type, timeout):
        return {}

    with pytest.raises(SpeechError):
        transcribe(SERVER, WAV, "audio/wav", transport=empty)


def test_http_post_audio_reports_unreachable_server():
    with pytest.raises(SpeechError, match="could not reach"):
        http_post_audio("http://127.0.0.1:9/v1/audio/transcriptions", {}, WAV, "audio/wav", 2)


def test_discarding_a_recording_drops_it(session):
    view = record(session)
    gone = discard_capture(session, view.id)
    assert gone.status is CaptureStatus.READY
    assert not gone.has_audio
    assert not gone.needs_review


def test_a_recording_interrupted_by_a_restart_is_converted(session, factory):
    view = record(session)
    row = session.get(Capture, view.id)
    row.status = CaptureStatus.TRANSCRIBING
    session.add(row)
    session.commit()
    transport, _ = heard("buy milk")
    options = CaptureOptions(today=TODAY, speech=SERVER, speech_transport=transport)
    worker = resume_interrupted(factory, options)
    assert worker is not None
    worker.join(timeout=10)
    assert get_capture(session, view.id).status is CaptureStatus.READY


def test_discarding_while_it_is_converted_drops_it(session):
    view = record(session)

    def discarded_meanwhile(url, fields, audio, audio_type, timeout):
        discard_capture(session, view.id)
        return {"text": "buy milk"}

    options = CaptureOptions(speech=SERVER, speech_transport=discarded_meanwhile)
    gone = transcribe_capture(session, view.id, options)
    assert (gone.status, gone.transcript_raw) == (CaptureStatus.READY, "")
    assert list_captures(session) == []
