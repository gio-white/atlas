"""Measure voice capture on this machine: speech to text, then splitting into items.

Run it on the laptop that will host Atlas, from the repository root:

    # Text only: how fast and how well the parser splits typed captures
    uv run python tools/bench_capture.py --texts tools/bench_samples.txt

    # The same with the local model (llama.cpp's llama-server or Ollama running)
    uv run python tools/bench_capture.py --texts tools/bench_samples.txt \\
        --model-url http://127.0.0.1:8080 --model-name gemma-4-e2b

    # Speech to text too: a folder of 16 kHz mono .wav files, each with an optional .txt
    # holding what was really said (for the word error rate)
    uv run --with "onnx-asr[cpu,hub]" python tools/bench_capture.py --audio ~/atlas-bench

Prints one row per sample and a summary, and writes the rows as JSON with --json.
Nothing is stored in Atlas: the parser runs against an empty catalog.
"""

import argparse
import json
import os
import platform
import re
import statistics
import time
import wave
from dataclasses import asdict, dataclass
from datetime import date
from pathlib import Path

from atlas.domain.capture import Catalog, clean_transcript, rule_proposals
from atlas.services.capture_model import CaptureModelError, ask_model
from atlas.settings import LocalModel

STT_MODEL = "nemo-parakeet-tdt-0.6b-v3"


@dataclass
class Row:
    sample: str
    audio_s: float | None = None
    stt_s: float | None = None
    realtime_x: float | None = None
    wer: float | None = None
    transcript: str = ""
    parse_s: float | None = None
    parser: str = ""
    items: int = 0
    kinds: str = ""
    error: str = ""


def main() -> None:
    args = _arguments()
    print(_machine())
    rows: list[Row] = []
    model = (
        LocalModel(url=args.model_url.rstrip("/"), name=args.model_name) if args.model_url else None
    )
    if args.audio:
        rows += _audio_rows(Path(args.audio).expanduser(), args.int8)
    if args.texts:
        lines = Path(args.texts).read_text(encoding="utf-8").splitlines()
        kept = [line.strip() for line in lines if line.strip() and not line.startswith("#")]
        rows += [Row(sample=f"text {i + 1}", transcript=line) for i, line in enumerate(kept)]
    if not rows:
        raise SystemExit("give --audio and/or --texts")
    for row in rows:
        if row.transcript:
            _parse(row, model)
        _print(row)
    _summary(rows)
    if args.json:
        Path(args.json).write_text(json.dumps([asdict(row) for row in rows], indent=2))


def _arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--audio", help="folder of 16 kHz mono .wav files")
    parser.add_argument("--texts", help="file with one capture per line")
    parser.add_argument("--model-url", help="llama-server or Ollama base URL")
    parser.add_argument("--model-name", default="local", help="model name to send")
    parser.add_argument("--int8", action="store_true", help="use the int8 speech model")
    parser.add_argument("--json", help="write the rows to this file")
    return parser.parse_args()


def _machine() -> str:
    memory = ""
    meminfo = Path("/proc/meminfo")
    if meminfo.exists():
        match = re.search(r"MemTotal:\s+(\d+)", meminfo.read_text())
        if match:
            memory = f", {int(match.group(1)) / 1024 / 1024:.1f} GB RAM"
    cpu = platform.processor() or platform.machine()
    cpuinfo = Path("/proc/cpuinfo")
    if cpuinfo.exists():
        match = re.search(r"model name\s*:\s*(.+)", cpuinfo.read_text())
        if match:
            cpu = match.group(1).strip()
    return f"{cpu}, {os.cpu_count()} threads{memory}, {platform.system()} {platform.release()}"


def _audio_rows(folder: Path, int8: bool) -> list[Row]:
    try:
        import onnx_asr
    except ImportError as exc:
        raise SystemExit(
            'speech needs onnx-asr: uv run --with "onnx-asr[cpu,hub]" python tools/bench_capture.py'
        ) from exc
    started = time.monotonic()
    try:
        model = (
            onnx_asr.load_model(STT_MODEL, quantization="int8")
            if int8
            else onnx_asr.load_model(STT_MODEL)
        )
    except TypeError:
        model = onnx_asr.load_model(STT_MODEL)
    print(f"Loaded {STT_MODEL}{' (int8)' if int8 else ''} in {time.monotonic() - started:.1f} s")
    rows: list[Row] = []
    for path in sorted(folder.glob("*.wav")):
        row = Row(sample=path.name, audio_s=_duration(path))
        started = time.monotonic()
        try:
            row.transcript = str(model.recognize(str(path))).strip()
        except Exception as exc:  # report and carry on with the next file
            row.error = f"speech: {exc}"
            rows.append(row)
            continue
        row.stt_s = time.monotonic() - started
        if row.audio_s and row.stt_s:
            row.realtime_x = row.audio_s / row.stt_s
        reference = path.with_suffix(".txt")
        if reference.exists():
            row.wer = word_error_rate(reference.read_text(encoding="utf-8"), row.transcript)
        rows.append(row)
    return rows


def _duration(path: Path) -> float | None:
    try:
        with wave.open(str(path)) as audio:
            return audio.getnframes() / float(audio.getframerate())
    except (wave.Error, OSError):
        return None


def _parse(row: Row, model: LocalModel | None) -> None:
    text = clean_transcript(row.transcript) or row.transcript
    today = date.today()
    started = time.monotonic()
    proposals = []
    row.parser = "rules"
    if model is not None:
        try:
            proposals = ask_model(model, text, Catalog(), today).proposals
            row.parser = model.name
        except CaptureModelError as exc:
            row.error = f"model: {exc}"
    if not proposals:
        proposals = rule_proposals(text, Catalog(), today)
    row.parse_s = time.monotonic() - started
    row.items = len(proposals)
    row.kinds = ", ".join(f"{p.kind.value}:{p.title}" for p in proposals)


def word_error_rate(reference: str, hypothesis: str) -> float:
    ref = re.findall(r"\w+", reference.lower())
    hyp = re.findall(r"\w+", hypothesis.lower())
    if not ref:
        return 0.0
    previous = list(range(len(hyp) + 1))
    for i, word in enumerate(ref, 1):
        current = [i] + [0] * len(hyp)
        for j, other in enumerate(hyp, 1):
            current[j] = min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (word != other))
        previous = current
    return previous[-1] / len(ref)


def _print(row: Row) -> None:
    parts = [row.sample]
    if row.audio_s is not None:
        parts.append(f"audio {row.audio_s:.1f} s")
    if row.stt_s is not None:
        parts.append(f"speech {row.stt_s:.2f} s ({row.realtime_x or 0:.0f}x real time)")
    if row.wer is not None:
        parts.append(f"WER {row.wer:.0%}")
    if row.parse_s is not None:
        parts.append(f"split {row.parse_s:.2f} s by {row.parser} into {row.items}")
    print(" | ".join(parts))
    if row.kinds:
        print(f"    {row.kinds}")
    if row.error:
        print(f"    ! {row.error}")


def _summary(rows: list[Row]) -> None:
    def median(values: list[float]) -> str:
        return f"{statistics.median(values):.2f} s" if values else "n/a"

    speech = [row.stt_s for row in rows if row.stt_s is not None]
    split = [row.parse_s for row in rows if row.parse_s is not None]
    wers = [row.wer for row in rows if row.wer is not None]
    print()
    print(f"Median speech to text: {median(speech)} over {len(speech)} files")
    print(f"Median split: {median(split)} over {len(split)} samples")
    if wers:
        print(f"Mean word error rate: {statistics.mean(wers):.0%}")


if __name__ == "__main__":
    main()
