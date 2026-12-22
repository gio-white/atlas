# 0028 — Short answers from the local model

Status: accepted (2026-12-22, Giorgio asked for the voice review to be built).

## Context

[0017](0017-local-models-for-capture.md) had the model fill a JSON object per item: kind, title,
text, date words, priority, reference, and value. On a laptop processor a small model writes
about 10 to 15 tokens a second, so a short capture took about 16 s, most of it spent repeating
the capture's own words. Small models also ran on until the timeout.

## Decision

- The model writes one line per item: its kind, what it refers to, and the exact words. Atlas
  reads every other field from those words, with the code the built-in rules already use.
- The list it chooses from follows the instructions in a fixed order, so the server's prompt
  cache covers all but the new text.
- A llama.cpp grammar replaces the JSON schema. Atlas checks each line again itself, because
  other servers ignore the grammar: words that were never said are dropped, skipped clauses are
  added back, and a tick whose habit is not named waits for approval instead of being filed.
- Gemma 4 E2B (QAT) is the recommended model. Qwen 3.5 2B was no better than the rules.
- Both model processes unload when idle and are woken when Speak is pressed.

## Consequences

- Splitting is about six times faster, and the answer has a limit.
- Titles are your own words, trimmed, instead of the model's rewording.
- A model that cannot follow the line format produces nothing usable, and the rules take over.
