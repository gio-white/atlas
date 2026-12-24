"""A small speech-to-text server for Atlas voice capture, on this machine.

Loads Parakeet TDT 0.6B v3 (25 European languages, English and Italian included) through
onnx-asr once, then answers the OpenAI-style endpoint Atlas calls:

    POST /v1/audio/transcriptions   multipart: file (16 kHz mono WAV), model, response_format
                                    -> {"text": "...", "seconds": 0.8}
    POST /warm                      load the model now, before a recording arrives
    GET  /health                    -> {"ok": true, "model": "...", "loaded": true}

Run it next to Atlas, from the repository root (the first run downloads the model, ~650 MB):

    uv run --with "onnx-asr[cpu,hub]" python tools/speech_server.py
    # then start Atlas with
    ATLAS_SPEECH_URL=http://127.0.0.1:8090 uv run atlas serve

It listens on 127.0.0.1 only. --full loads the unquantized model (slower, a little better).
A long recording is read in pieces of about 20 seconds, cut where you pause: in one piece, five
minutes need about three times the memory and the time. After --idle-minutes without work the
model is unloaded; Atlas wakes it when you press Speak. --threads limits the processor it uses.
"""

import argparse
import contextlib
import ctypes
import gc
import io
import json
import time
import wave
from array import array
from collections.abc import Callable
from email.parser import BytesParser
from email.policy import HTTP
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock, Timer
from typing import Any

MODEL = "nemo-parakeet-tdt-0.6b-v3"
MAX_BYTES = 25 * 1024 * 1024


RATE = 16000
PIECE_SECONDS = 20
"""Where a long recording is cut: at the quietest moment in the PIECE_SPREAD seconds around it."""
PIECE_SPREAD = 10
FRAME = RATE // 20  # 50 ms


def pieces(samples: array, rate: int = RATE) -> list[tuple[int, int]]:
    """(start, end) of each part of a recording, cut at pauses about every PIECE_SECONDS. A
    recording that fits in one piece stays whole."""
    longest = (PIECE_SECONDS + PIECE_SPREAD // 2) * rate
    parts: list[tuple[int, int]] = []
    start = 0
    while len(samples) - start > longest:
        first = start + (PIECE_SECONDS - PIECE_SPREAD // 2) * rate
        cut = min(
            range(first, start + longest - FRAME, FRAME),
            key=lambda at: sum(abs(sample) for sample in samples[at - FRAME : at + 2 * FRAME : 4]),
        )
        cut += FRAME // 2
        parts.append((start, cut))
        start = cut
    parts.append((start, len(samples)))
    return parts


def read_wav(audio: bytes) -> array:
    """The samples of a 16 kHz mono 16-bit WAV, the format the Atlas page records."""
    with wave.open(io.BytesIO(audio)) as recording:
        if (recording.getframerate(), recording.getnchannels(), recording.getsampwidth()) != (
            RATE,
            1,
            2,
        ):
            raise ValueError("send 16 kHz mono 16-bit WAV")
        samples = array("h")
        samples.frombytes(recording.readframes(recording.getnframes()))
    return samples


class Recognizer:
    """The speech model, loaded when first needed and unloaded after a while without work."""

    def __init__(self, load: Callable[[], Callable[[array], str]], idle_seconds: float) -> None:
        self._load = load
        self._idle_seconds = idle_seconds
        self._recognize: Callable[[array], str] | None = None
        self._lock = Lock()  # one recognition at a time: the laptop has little memory
        self._timer: Timer | None = None
        self._idle_from = 0.0

    @property
    def loaded(self) -> bool:
        return self._recognize is not None

    def warm(self) -> None:
        with self._lock:
            self._ready()
            self._rest()

    def text(self, samples: array) -> str:
        with self._lock:
            recognize = self._ready()
            try:
                heard = [recognize(samples[start:end]).strip() for start, end in pieces(samples)]
            finally:
                self._rest()
        return " ".join(part for part in heard if part)

    def _ready(self) -> Callable[[array], str]:
        if self._timer is not None:
            self._timer.cancel()
        if self._recognize is None:
            started = time.perf_counter()
            self._recognize = self._load()
            print(f"{MODEL} loaded in {time.perf_counter() - started:.1f} s", flush=True)
        return self._recognize

    def _rest(self) -> None:
        """Start counting the idle time. Work that begins before it is over cancels it."""
        if self._idle_seconds <= 0:
            return
        self._idle_from = time.monotonic()
        self._timer = Timer(self._idle_seconds, self._unload)
        self._timer.daemon = True
        self._timer.start()

    def _unload(self) -> None:
        with self._lock:
            if time.monotonic() - self._idle_from < self._idle_seconds:
                return  # it was used again while this waited its turn
            self._recognize = None
            _give_memory_back()
        print("Idle: the model is unloaded until you speak again", flush=True)


def _give_memory_back() -> None:
    gc.collect()
    with contextlib.suppress(OSError, AttributeError):  # glibc only; elsewhere it stays cached
        ctypes.CDLL("libc.so.6").malloc_trim(0)


def load_parakeet(full: bool, threads: int) -> Callable[[array], str]:
    import numpy
    import onnx_asr
    import onnxruntime

    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = threads
    # Memory is handed back after each piece instead of being kept for the largest one seen.
    options.enable_cpu_mem_arena = False
    model = onnx_asr.load_model(MODEL, quantization=None if full else "int8", sess_options=options)

    def recognize(samples: array) -> str:
        wave_form = numpy.frombuffer(samples, dtype=numpy.int16).astype(numpy.float32) / 32768
        return str(model.recognize(wave_form, sample_rate=RATE))

    return recognize


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8090)
    parser.add_argument("--full", action="store_true", help="load the unquantized model")
    parser.add_argument("--threads", type=int, default=0, help="processor threads (0: all cores)")
    parser.add_argument(
        "--idle-minutes",
        type=float,
        default=15,
        help="unload the model after this long without work (0: never)",
    )
    args = parser.parse_args()
    recognizer = Recognizer(lambda: load_parakeet(args.full, args.threads), args.idle_minutes * 60)
    recognizer.warm()  # so a missing model or package shows now, not at the first recording
    server = make_server(args.host, args.port, recognizer)
    print(f"Listening on http://{args.host}:{args.port}", flush=True)
    with contextlib.suppress(KeyboardInterrupt):
        server.serve_forever()


def make_server(host: str, port: int, recognizer: Recognizer) -> ThreadingHTTPServer:
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path.rstrip("/") == "/health":
                self._json(200, {"ok": True, "model": MODEL, "loaded": recognizer.loaded})
            else:
                self._json(404, {"error": "not found"})

        def do_POST(self) -> None:
            # Atlas sends no Origin; a web page always does, and has no business here.
            if self.headers.get("Origin") is not None:
                self._json(403, {"error": "only Atlas may use this server"})
                return
            if self.path.rstrip("/") == "/warm":
                recognizer.warm()
                self._json(200, {"ok": True})
                return
            if self.path.rstrip("/") != "/v1/audio/transcriptions":
                self._json(404, {"error": "not found"})
                return
            length = int(self.headers.get("Content-Length") or 0)
            if length <= 0 or length > MAX_BYTES:
                self._json(413, {"error": "the recording is empty or too large"})
                return
            audio = _file_part(self.headers.get("Content-Type", ""), self.rfile.read(length))
            if audio is None:
                self._json(400, {"error": "send the recording as the multipart field 'file'"})
                return
            began = time.perf_counter()
            try:
                text = recognizer.text(read_wav(audio))
            except Exception as exc:  # report it to Atlas, which keeps the recording
                self._json(400, {"error": f"could not read the recording: {exc}"})
                return
            seconds = time.perf_counter() - began
            print(
                f"{len(audio) / 32000:.1f} s of audio -> {seconds:.2f} s, {len(text)} characters",
                flush=True,
            )
            self._json(200, {"text": text, "seconds": round(seconds, 2)})

        def _json(self, status: int, body: dict[str, Any]) -> None:
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, format: str, *args: Any) -> None:
            return

    return ThreadingHTTPServer((host, port), Handler)


def _file_part(content_type: str, body: bytes) -> bytes | None:
    if not content_type.startswith("multipart/form-data"):
        return None
    message = BytesParser(policy=HTTP).parsebytes(
        f"Content-Type: {content_type}\r\n\r\n".encode() + body
    )
    for part in message.iter_parts():
        if part.get_param("name", header="content-disposition") == "file":
            payload = part.get_payload(decode=True)
            return payload if isinstance(payload, bytes) else None
    return None


if __name__ == "__main__":
    main()
