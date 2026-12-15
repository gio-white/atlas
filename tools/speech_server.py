"""A small speech-to-text server for Atlas voice capture, on this machine.

Loads Parakeet TDT 0.6B v3 (25 European languages, English and Italian included) through
onnx-asr once, then answers the OpenAI-style endpoint Atlas calls:

    POST /v1/audio/transcriptions   multipart: file (16 kHz mono WAV), model, response_format
                                    -> {"text": "...", "seconds": 0.8}
    GET  /health                    -> {"ok": true, "model": "..."}

Run it next to Atlas, from the repository root (the first run downloads the model, ~650 MB):

    uv run --with "onnx-asr[cpu,hub]" python tools/speech_server.py
    # then start Atlas with
    ATLAS_SPEECH_URL=http://127.0.0.1:8090 uv run atlas serve

It listens on 127.0.0.1 only. --full loads the unquantized model (slower, a little better).
"""

import argparse
import contextlib
import json
import tempfile
import time
from email.parser import BytesParser
from email.policy import HTTP
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock
from typing import Any

MODEL = "nemo-parakeet-tdt-0.6b-v3"
MAX_BYTES = 25 * 1024 * 1024


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8090)
    parser.add_argument("--full", action="store_true", help="load the unquantized model")
    args = parser.parse_args()

    import onnx_asr

    started = time.perf_counter()
    model = (
        onnx_asr.load_model(MODEL) if args.full else onnx_asr.load_model(MODEL, quantization="int8")
    )
    print(f"{MODEL} loaded in {time.perf_counter() - started:.1f} s")
    lock = Lock()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path.rstrip("/") == "/health":
                self._json(200, {"ok": True, "model": MODEL})
            else:
                self._json(404, {"error": "not found"})

        def do_POST(self) -> None:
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
            with tempfile.NamedTemporaryFile(suffix=".wav") as handle:
                handle.write(audio)
                handle.flush()
                began = time.perf_counter()
                try:
                    with lock:  # one recognition at a time: the laptop has little memory
                        text = str(model.recognize(handle.name)).strip()
                except Exception as exc:  # report it to Atlas, which keeps the recording
                    self._json(400, {"error": f"could not read the recording: {exc}"})
                    return
            seconds = time.perf_counter() - began
            print(f"{len(audio) / 32000:.1f} s of audio -> {seconds:.2f} s: {text[:60]}")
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

    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"Listening on http://{args.host}:{args.port}")
    with contextlib.suppress(KeyboardInterrupt):
        server.serve_forever()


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
