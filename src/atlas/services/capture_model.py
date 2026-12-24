"""Ask a local language model to split a transcript into items.

Talks to llama.cpp's `llama-server` or Ollama through the OpenAI-style
`/v1/chat/completions` endpoint. The model only labels: one short line per item with its kind,
what it refers to on a list Atlas gives it, and your exact words. Writing is what costs a small
model time, so titles, dates, priorities, values, and place ranking are read from those words by
Atlas code (`domain/capture.py`, `domain/when.py`).
"""

import http.client
import json
import re
import time as clock
import urllib.error
import urllib.request
from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import date
from typing import Any, Protocol

from atlas.domain.capture import (
    PLACE_KINDS,
    Catalog,
    CatalogEntry,
    ItemKind,
    Proposal,
    left_out,
    names,
    read_item,
    same_word,
    says_to_do,
    similarity,
    whole_span,
)
from atlas.domain.when import fold
from atlas.settings import LocalModel

MODEL_TIMEOUT_SECONDS = 90
LOADING_SECONDS = 30
MAX_ITEMS = 40
MAX_PLACES_IN_PROMPT = 40
MAX_TASKS_IN_PROMPT = 20
MAX_NAMED_IN_PROMPT = 25

_PREFIX: dict[str, str] = {
    "ambition": "a",
    "goal": "g",
    "milestone": "ms",
    "chapter": "c",
    "side_quest": "s",
    "task": "t",
    "habit": "h:",
    "metric": "m:",
}
_LABELS: dict[str, str] = {
    "ambition": "Ambition",
    "goal": "Goal",
    "milestone": "Milestone",
    "chapter": "Chapter",
    "side_quest": "Side quest",
    "task": "Open task",
    "habit": "Habit",
    "metric": "Metric",
}

# Kept identical between calls, with the list right after it in a fixed order, so the model
# server can reuse both from its prompt cache: only the text is new each time.
SYSTEM_PROMPT = """You split what a person said into items for Atlas, their life tracker.
They may speak English or Italian.
Write one line per item: kind ref | exact words
Kinds:
- task: something still to do. ref is the listed place it belongs to, or -
- note: a thought, fact, idea or remark; nothing to do. ref -
- goal: a new outcome they want to reach. side_quest: a new project. \
ambition: a broad life direction. ref -
- done: they already finished a listed open task. ref is that task.
- metric: they give a number for a listed metric. ref is that metric.
- habit: they say they did one of the listed habits, by name or in the other language. \
ref is that habit. Anything else they did is done or note.
Copy the exact words, with their dates and numbers. Several things to do make several lines. \
Skip nothing, add nothing, never write the same words twice. Write end after the last item.

Example list: h:yoga Habit: Yoga; m:coffee Metric: Coffee; t901 Open task: Return library books; \
g902 Goal: Buy a house
Example: "Did yoga and had 2 coffees. I returned the library books. Idea. A shelf by the door. \
Call the broker Monday and buy bread. I met Paul."
habit h:yoga | Did yoga
metric m:coffee | had 2 coffees
done t901 | I returned the library books
note - | Idea. A shelf by the door
task g902 | Call the broker Monday
task - | buy bread
note - | I met Paul
end
Example: "Voglio imparare a nuotare. Ho fatto yoga. Mi sembra che dormo meglio, poi devo pagare \
l'affitto domani."
goal - | Voglio imparare a nuotare
habit h:yoga | Ho fatto yoga
note - | Mi sembra che dormo meglio
task - | devo pagare l'affitto domani
end"""

_LINE = re.compile(r"^\W*(?P<kind>[a-z_]+)\s+(?P<ref>\S+)\s*\|\s*(?P<text>.+)$")
_KINDS: dict[str, ItemKind] = {
    "task": ItemKind.TASK,
    "note": ItemKind.NOTE,
    "goal": ItemKind.GOAL,
    "side_quest": ItemKind.SIDE_QUEST,
    "ambition": ItemKind.AMBITION,
    "habit": ItemKind.HABIT_TICK,
    "metric": ItemKind.METRIC_VALUE,
    "done": ItemKind.COMPLETE_TASK,
}
# What an item of each kind acts on. Without it the line is kept as a note.
_ACTS_ON: dict[ItemKind, str] = {
    ItemKind.HABIT_TICK: "habit",
    ItemKind.METRIC_VALUE: "metric",
    ItemKind.COMPLETE_TASK: "task",
}


class CaptureModelError(Exception):
    """The local model could not be reached or gave an answer Atlas cannot use."""


class Transport(Protocol):
    def __call__(self, url: str, payload: dict[str, Any], timeout: float) -> dict[str, Any]: ...


def http_post_json(url: str, payload: dict[str, Any], timeout: float) -> dict[str, Any]:
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    loading_until = clock.monotonic() + min(timeout, LOADING_SECONDS)
    try:
        while True:
            try:
                with urllib.request.urlopen(request, timeout=timeout) as response:
                    return json.loads(response.read().decode("utf-8"))
            except urllib.error.HTTPError as exc:
                # llama-server answers 503 while it is still loading the model.
                if exc.code != 503 or clock.monotonic() >= loading_until:
                    raise
            clock.sleep(0.5)
    except urllib.error.HTTPError as exc:
        raise CaptureModelError(f"the model server answered {exc.code}") from exc
    except (urllib.error.URLError, http.client.HTTPException, OSError, ValueError) as exc:
        reason = getattr(exc, "reason", exc)
        raise CaptureModelError(f"could not reach the model server: {reason}") from exc


@dataclass(frozen=True)
class ModelAnswer:
    proposals: list[Proposal]
    seconds: float


def ask_model(
    model: LocalModel,
    text: str,
    catalog: Catalog,
    today: date,
    *,
    transport: Transport | None = None,
) -> ModelAnswer:
    """Split `text` with the local model. Raises CaptureModelError when it fails."""
    refs, listing = prompt_listing(text, catalog)
    started = clock.monotonic()
    answer = _post(
        model, listing, refs, text, _answer_limit(text), MODEL_TIMEOUT_SECONDS, transport
    )
    seconds = clock.monotonic() - started
    try:
        choice = answer["choices"][0]
        content = choice["message"]["content"]
        cut_off = choice.get("finish_reason") == "length"
    except (KeyError, IndexError, TypeError, AttributeError) as exc:
        raise CaptureModelError("the model's answer was not in the expected form") from exc
    if cut_off:
        # Half an answer would silently lose what you said last; the rules read all of it.
        raise CaptureModelError("the model's answer ran too long")
    return ModelAnswer(
        proposals=read_answer(str(content or ""), text, refs, catalog, today), seconds=seconds
    )


def warm_model(model: LocalModel, catalog: Catalog, *, transport: Transport | None = None) -> None:
    """Have the server load the model and read the instructions and the list, so that only your
    words are left to read when they arrive. Raises CaptureModelError when it fails."""
    refs, listing = prompt_listing("", catalog)
    _post(model, listing, refs, "-", 1, MODEL_TIMEOUT_SECONDS, transport)


def _post(
    model: LocalModel,
    listing: str,
    refs: dict[str, CatalogEntry],
    text: str,
    max_tokens: int,
    timeout: float,
    transport: Transport | None,
) -> dict[str, Any]:
    payload = {
        "model": model.name,
        "temperature": 0,
        "max_tokens": max_tokens,
        "messages": [
            {"role": "system", "content": f"{SYSTEM_PROMPT}\n\nReal list:\n{listing}"},
            {"role": "user", "content": text},
        ],
        # llama.cpp only; servers that do not know these two ignore them.
        "grammar": answer_grammar(refs),
        "chat_template_kwargs": {"enable_thinking": False},
    }
    return (transport or http_post_json)(f"{model.url}/v1/chat/completions", payload, timeout)


def _answer_limit(text: str) -> int:
    """Room for every word copied once, plus a kind and reference per item. A model that starts
    repeating itself stops here instead of keeping the processor busy until the timeout."""
    return 80 + len(text)


def answer_grammar(refs: dict[str, CatalogEntry]) -> str:
    """The lines the model may write (llama.cpp's GBNF): known kinds, only listed references."""

    def one_of(kinds: frozenset[str]) -> str:
        return " | ".join(
            json.dumps(ref) for ref, entry in refs.items() if str(entry.kind) in kinds
        )

    items = ['"note -"', '"goal -"', '"side_quest -"', '"ambition -"']
    places = one_of(frozenset(kind.value for kind in PLACE_KINDS[ItemKind.TASK]))
    items.append(f'"task " ("-" | {places})' if places else '"task -"')
    for word, kind in _KINDS.items():
        if kind in _ACTS_ON and (targets := one_of(frozenset({_ACTS_ON[kind]}))):
            items.append(f'"{word} " ({targets})')
    return (
        f'root ::= line{{1,{MAX_ITEMS}}} "end"\n'
        'line ::= item " | " [^\\n|]{2,400} "\\n"\n'
        f"item ::= {' | '.join(items)}\n"
    )


def read_answer(
    answer: str, text: str, refs: dict[str, CatalogEntry], catalog: Catalog, today: date
) -> list[Proposal]:
    """The items in the model's lines. A line whose words you never said is dropped, and so is
    a second task, note, or goal made from words that already became one. What the model skipped
    is added at the end."""
    said = set(_words(text))
    found: list[tuple[ItemKind, str, CatalogEntry | None, bool]] = []
    used: list[tuple[str, str]] = []
    for line in answer.splitlines():
        match = _LINE.match(line.strip())
        kind = _KINDS.get(match["kind"]) if match is not None else None
        if match is None or kind is None:
            continue
        span = match["text"].strip()
        words = _words(span)
        if not words or not all(any(same_word(word, other) for other in said) for word in words):
            continue
        entry = refs.get(match["ref"])
        if kind in _ACTS_ON and (entry is None or str(entry.kind) != _ACTS_ON[kind]):
            kind, entry = ItemKind.NOTE, None
        named = kind not in _ACTS_ON or entry is None or names(span, entry)
        if not named and says_to_do(span):
            kind, entry = ItemKind.TASK, None
        # One sentence can be both a tick and a value ("read 20 pages"), but not two new items.
        use = _ACTS_ON.get(kind, "new")
        phrase = f" {' '.join(words)} "
        if any(use == other and phrase in earlier for other, earlier in used):
            continue
        used.append((use, phrase))
        found.append((kind, span, entry, named))
    spans = [span for _, span, _, _ in found]
    proposals = [
        replace(
            read_item(kind, whole_span(span, text, spans, today), catalog, today, entry), sure=named
        )
        for kind, span, entry, named in found
    ]
    proposals += left_out(text, proposals, catalog, today)
    # A tick the words never name, read from words that already became something else, is a guess.
    return [
        item
        for item in proposals
        if item.sure or not any(item.span in other.span for other in proposals if other.sure)
    ]


def _words(text: str) -> list[str]:
    return re.findall(r"\w+", fold(text))


def prompt_listing(text: str, catalog: Catalog) -> tuple[dict[str, CatalogEntry], str]:
    """The entries the model may refer to and the list as written in the prompt. The order never
    depends on the text, and what changes most (open tasks) comes last, so the server can reuse
    what it read last time. Only a list over its limit is narrowed to the closest to the text."""
    chosen: list[CatalogEntry] = []
    chosen += catalog.habits[:MAX_NAMED_IN_PROMPT]
    chosen += catalog.metrics[:MAX_NAMED_IN_PROMPT]
    chosen += _closest(text, catalog.places, MAX_PLACES_IN_PROMPT)
    chosen += _closest(text, catalog.tasks, MAX_TASKS_IN_PROMPT)
    refs: dict[str, CatalogEntry] = {}
    lines: list[str] = []
    for entry in chosen:
        kind = str(entry.kind)
        ref = f"{_PREFIX[kind]}{entry.key}"
        refs[ref] = entry
        lines.append(f"{ref} {_LABELS[kind]}: {' '.join(entry.label.split())}")
    return refs, "\n".join(lines) or "(empty)"


def _closest(text: str, entries: Sequence[CatalogEntry], limit: int) -> list[CatalogEntry]:
    if len(entries) <= limit:
        return list(entries)
    ranked = sorted(range(len(entries)), key=lambda i: -similarity(text, entries[i].label))
    return [entries[i] for i in sorted(ranked[:limit])]
