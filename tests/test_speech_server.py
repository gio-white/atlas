"""The speech sidecar's own logic, with a stand-in for the model."""

import importlib.util
import io
import json
import threading
import time
import urllib.error
import urllib.request
import wave
from array import array
from pathlib import Path

import pytest

SOURCE = Path(__file__).resolve().parents[1] / "tools" / "speech_server.py"
spec = importlib.util.spec_from_file_location("speech_server", SOURCE)
assert spec is not None and spec.loader is not None
speech_server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(speech_server)
RATE = speech_server.RATE


def loud(seconds):
    return array("h", [8000, -8000]) * int(seconds * RATE / 2)


def quiet(seconds):
    return array("h", bytes(2 * int(seconds * RATE)))


def wav(samples, rate=RATE):
    out = io.BytesIO()
    with wave.open(out, "wb") as recording:
        recording.setnchannels(1)
        recording.setsampwidth(2)
        recording.setframerate(rate)
        recording.writeframes(samples.tobytes())
    return out.getvalue()


def test_a_short_recording_stays_whole():
    samples = loud(20)
    assert speech_server.pieces(samples) == [(0, len(samples))]


def test_a_long_recording_is_cut_where_you_pause():
    samples = loud(18) + quiet(0.4) + loud(21) + quiet(0.4) + loud(10)
    parts = speech_server.pieces(samples)
    assert [start for start, _ in parts[1:]] == [end for _, end in parts[:-1]]
    assert (parts[0][0], parts[-1][1]) == (0, len(samples))
    cuts = [end / RATE for _, end in parts[:-1]]
    assert len(cuts) == 2
    assert 18 <= cuts[0] <= 18.4
    assert 39.4 <= cuts[1] <= 39.8


def test_speech_without_a_pause_is_still_cut():
    assert all(end - start <= 25 * RATE for start, end in speech_server.pieces(loud(70)))


def fake(loads, idle_seconds=0.0):
    def load():
        loads.append(1)
        return lambda samples: f" {len(samples) // RATE}s "

    return speech_server.Recognizer(load, idle_seconds)


def test_the_model_is_unloaded_when_idle_and_loaded_again():
    loads = []
    recognizer = fake(loads, idle_seconds=0.05)
    assert recognizer.text(loud(2)) == "2s"
    deadline = time.monotonic() + 5
    while recognizer.loaded and time.monotonic() < deadline:
        time.sleep(0.02)
    assert not recognizer.loaded
    recognizer.warm()
    assert len(loads) == 2


@pytest.fixture
def server():
    loads = []
    running = speech_server.make_server("127.0.0.1", 0, fake(loads))
    thread = threading.Thread(target=running.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{running.server_port}", loads
    running.shutdown()
    running.server_close()


def send(url, recording):
    """A recording in the form Atlas sends (server/src/captures/speech.rs)."""
    line = "atlas-recording-0"
    head = f'--{line}\r\nContent-Disposition: form-data; name="model"\r\n\r\nparakeet\r\n'
    head += (
        f'--{line}\r\nContent-Disposition: form-data; name="file"; filename="capture.wav"\r\n'
        "Content-Type: audio/wav\r\n\r\n"
    )
    asked = urllib.request.Request(
        f"{url}/v1/audio/transcriptions",
        data=head.encode() + recording + f"\r\n--{line}--\r\n".encode(),
        headers={"Content-Type": f"multipart/form-data; boundary={line}"},
    )
    with urllib.request.urlopen(asked) as answer:
        return json.load(answer)


def test_it_is_woken_and_turns_a_recording_into_text(server):
    url, loads = server
    with urllib.request.urlopen(f"{url}/health") as answer:
        assert json.load(answer)["loaded"] is False
    urllib.request.urlopen(f"{url}/warm", data=b"").close()
    assert loads == [1]
    assert send(url, wav(loud(3)))["text"] == "3s"


def test_another_format_is_refused(server):
    url, _ = server
    with pytest.raises(urllib.error.HTTPError, match="400"):
        send(url, wav(loud(1), rate=8000))


def test_a_web_page_is_refused(server):
    url, loads = server
    asked = urllib.request.Request(
        f"{url}/warm", data=b"", headers={"Origin": "https://evil.example"}
    )
    with pytest.raises(urllib.error.HTTPError, match="403"):
        urllib.request.urlopen(asked)
    assert loads == []
