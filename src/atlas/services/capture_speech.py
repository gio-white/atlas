"""Turn a voice capture's recording into text with a speech server on this machine.

Talks to any server with the OpenAI-style `/v1/audio/transcriptions` endpoint: the
`tools/speech_server.py` sidecar (Parakeet through onnx-asr), or others such as Speaches or
LocalAI. The browser records and sends 16 kHz mono WAV, which every such server reads.
"""

import http.client
import json
import time as clock
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass
from typing import Any, Protocol

from atlas.settings import SpeechServer

SPEECH_TIMEOUT_SECONDS = 120
WARM_TIMEOUT_SECONDS = 30


class SpeechError(Exception):
    """The speech server could not be reached or gave no text. The recording is kept."""


class SpeechTransport(Protocol):
    def __call__(
        self, url: str, fields: dict[str, str], audio: bytes, audio_type: str, timeout: float
    ) -> dict[str, Any]: ...


@dataclass(frozen=True)
class Transcript:
    text: str
    language: str | None
    seconds: float


def transcribe(
    server: SpeechServer,
    audio: bytes,
    audio_type: str,
    *,
    transport: SpeechTransport | None = None,
) -> Transcript:
    """Send the recording and return what was said. Raises SpeechError when it fails."""
    post = transport or http_post_audio
    started = clock.perf_counter()
    answer = post(
        f"{server.url}/v1/audio/transcriptions",
        {"model": server.name, "response_format": "json"},
        audio,
        audio_type,
        SPEECH_TIMEOUT_SECONDS,
    )
    text = answer.get("text")
    if not isinstance(text, str) or not text.strip():
        raise SpeechError("the speech server heard nothing in this recording")
    language = answer.get("language")
    return Transcript(
        text=" ".join(text.split()),
        language=language if isinstance(language, str) and language else None,
        seconds=clock.perf_counter() - started,
    )


def warm_speech(server: SpeechServer) -> None:
    """Have the speech server load its model before the recording arrives. Only
    `tools/speech_server.py` has this; other servers answer 404, which is fine."""
    request = urllib.request.Request(f"{server.url}/warm", data=b"", method="POST")
    try:
        with urllib.request.urlopen(request, timeout=WARM_TIMEOUT_SECONDS):
            pass
    except (urllib.error.URLError, http.client.HTTPException, OSError, ValueError) as exc:
        raise SpeechError(f"could not wake the speech server: {exc}") from exc


def http_post_audio(
    url: str, fields: dict[str, str], audio: bytes, audio_type: str, timeout: float
) -> dict[str, Any]:
    boundary = f"atlas-{uuid.uuid4().hex}"
    body = bytearray()
    for name, value in fields.items():
        body += f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n'.encode()
        body += f"{value}\r\n".encode()
    extension = "wav" if "wav" in audio_type else "bin"
    body += (
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; '
        f'filename="capture.{extension}"\r\nContent-Type: {audio_type}\r\n\r\n'
    ).encode()
    body += audio + f"\r\n--{boundary}--\r\n".encode()
    request = urllib.request.Request(
        url,
        data=bytes(body),
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            answer = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raise SpeechError(f"the speech server answered {exc.code}") from exc
    except (urllib.error.URLError, http.client.HTTPException, OSError, ValueError) as exc:
        reason = getattr(exc, "reason", exc)
        raise SpeechError(f"could not reach the speech server: {reason}") from exc
    if not isinstance(answer, dict):
        raise SpeechError("the speech server's answer was not in the expected form")
    return answer
