# 0017 — Local models for capture

Status: accepted (2026-12-09, Giorgio). The answer format and the recommended model are replaced by
[0028](0028-short-model-answers.md).

## Context

Giorgio wants to capture by speaking naturally: the words are transcribed, cleaned up, split
into Atlas items, and dated, and each item gets a suggested place. Atlas runs on an old laptop
(Fedora, integrated graphics) that he reaches over Tailscale. He does not want a paid API for
now, and capture carries private thoughts.

## Decision

- Capture runs on the same machine as Atlas, with free local models only: Parakeet TDT 0.6B v3
  for speech (from the voice phase on) and a small instruct model (1 to 4B, such as Qwen 3.5 2B
  or Gemma 4 E2B) for splitting.
- The model runs in its own process (llama.cpp's `llama-server` or Ollama), which Atlas reaches
  on localhost through the OpenAI-style chat endpoint, configured by `ATLAS_MODEL_URL` and
  `ATLAS_MODEL_NAME`. It is the first outside process Atlas uses; Atlas works without it.
- The model only labels. Its answer is forced to a JSON schema, it copies date words as said,
  and it picks places by reference from a list Atlas gives it. Atlas code reads the dates,
  ranks the places, and files the items through the existing services.
- Speech to text is a second local process with the OpenAI-style transcription endpoint
  (`ATLAS_SPEECH_URL`; `tools/speech_server.py` serves Parakeet through onnx-asr). The browser
  sends 16 kHz mono WAV, so no ffmpeg is needed. A recording is stored only until it is text;
  when the server is down it is kept and converted later, never dropped or sent elsewhere.
- Built-in rules split captures when no model is set or it fails, so capture always works.
- In the first phase every item is reviewed, except notes and habit ticks, which are filed at
  once with an undo. Corrections are stored to measure accuracy before review is relaxed.

## Consequences

- No capture text leaves the machine. A cloud model can be added later as another
  `ATLAS_MODEL_URL` behind the same schema, by a new decision.
- Speed depends on the laptop: `tools/bench_capture.py` measures it there before a model is
  chosen.
- The model process is installed and kept running outside Atlas (a systemd user service on
  Fedora).
