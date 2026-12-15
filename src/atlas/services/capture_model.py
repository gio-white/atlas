"""Ask a local language model to split a transcript into items.

Talks to llama.cpp's `llama-server` or Ollama through the OpenAI-style
`/v1/chat/completions` endpoint, with the answer forced to a JSON schema so it always parses.
The model only labels: it copies date words as said and picks places by reference from a list
Atlas gives it. Dates, place ranking, and filing are Atlas code (`domain/capture.py`,
`domain/when.py`), so a small model is enough.
"""

import json
import time as clock
import urllib.error
import urllib.request
from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import date
from typing import Any, Protocol

from atlas.domain.capture import (
    PLACE_KINDS,
    TARGET_KINDS,
    Catalog,
    CatalogEntry,
    ItemKind,
    PlaceGuess,
    PlaceKind,
    Proposal,
    rank_places,
    similarity,
    with_places,
)
from atlas.domain.enums import TaskPriority
from atlas.domain.when import read_when
from atlas.settings import LocalModel

MODEL_TIMEOUT_SECONDS = 90
MAX_PLACES_IN_PROMPT = 15
MAX_TASKS_IN_PROMPT = 10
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

# Kept identical between calls so llama.cpp can reuse it from its prompt cache: only the list
# and the transcript after it are new each time.
SYSTEM_PROMPT = """You sort what a person said into items for Atlas, their life tracker.
They may speak English or Italian. Split the text into separate items, one per thing they want.
Kinds:
- task: something to do once.
- note: a thought, idea or remark to keep, not an action.
- habit_tick: they did one of their habits (pick it from the list).
- metric_value: a number to log on one of their metrics (pick it from the list).
- goal: a concrete outcome to reach, said as a new goal.
- side_quest: a new project not tied to a goal.
- ambition: a broad life direction.
- complete_task: they finished one of their open tasks (pick it from the list).
Fields:
- title: short, in their words and language, at most 8 words, no date words.
- text: the exact words of the input this item came from.
- when: the date and time words exactly as said ("next friday at 3pm"), or "".
- priority: "high" or "low" only if they said so, else "".
- ref: the reference of the list entry it belongs to or acts on (like g2 or h:pushups), or "".
- value: the number for metric_value, else null.
Never invent references. Answer with JSON only."""

ITEM_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "kind": {"type": "string", "enum": [kind.value for kind in ItemKind]},
                    "title": {"type": "string"},
                    "text": {"type": "string"},
                    "when": {"type": "string"},
                    "priority": {"type": "string", "enum": ["high", "low", ""]},
                    "ref": {"type": "string"},
                    "value": {"type": ["number", "null"]},
                },
                "required": ["kind", "title", "text", "when", "priority", "ref", "value"],
            },
        }
    },
    "required": ["items"],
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
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raise CaptureModelError(f"the model server answered {exc.code}") from exc
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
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
    post = transport or http_post_json
    refs, listing = prompt_listing(text, catalog)
    payload = {
        "model": model.name,
        "temperature": 0,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f"List:\n{listing}\n\nText:\n{text}"},
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": "capture", "strict": True, "schema": ITEM_SCHEMA},
        },
    }
    started = clock.monotonic()
    answer = post(f"{model.url}/v1/chat/completions", payload, MODEL_TIMEOUT_SECONDS)
    seconds = clock.monotonic() - started
    try:
        content = answer["choices"][0]["message"]["content"]
        items = json.loads(content)["items"]
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise CaptureModelError("the model's answer was not the expected JSON") from exc
    proposals = [
        proposal
        for raw in items
        if isinstance(raw, dict) and (proposal := _proposal(raw, refs, catalog, today)) is not None
    ]
    return ModelAnswer(proposals=proposals, seconds=seconds)


def prompt_listing(text: str, catalog: Catalog) -> tuple[dict[str, CatalogEntry], str]:
    """The entries the model may refer to, closest to the text first, and the list as written
    in the prompt."""
    chosen: list[CatalogEntry] = []
    chosen += _closest(text, catalog.places, MAX_PLACES_IN_PROMPT)
    chosen += list(catalog.habits[:MAX_NAMED_IN_PROMPT])
    chosen += list(catalog.metrics[:MAX_NAMED_IN_PROMPT])
    chosen += _closest(text, catalog.tasks, MAX_TASKS_IN_PROMPT)
    refs: dict[str, CatalogEntry] = {}
    lines: list[str] = []
    for entry in chosen:
        kind = str(entry.kind)
        ref = f"{_PREFIX[kind]}{entry.key}"
        refs[ref] = entry
        lines.append(f"{ref} {_LABELS[kind]}: {entry.label}")
    return refs, "\n".join(lines) or "(empty)"


def _closest(text: str, entries: Sequence[CatalogEntry], limit: int) -> list[CatalogEntry]:
    ranked = sorted(entries, key=lambda entry: -similarity(text, entry.label))
    return ranked[:limit]


def _proposal(
    raw: dict[str, Any], refs: dict[str, CatalogEntry], catalog: Catalog, today: date
) -> Proposal | None:
    try:
        kind = ItemKind(raw.get("kind"))
    except ValueError:
        return None
    title = str(raw.get("title") or "").strip()
    span = str(raw.get("text") or "").strip()
    if not title and not span:
        return None
    when = read_when(str(raw.get("when") or "") or span, today)
    priority = {"high": TaskPriority.HIGH, "low": TaskPriority.LOW}.get(
        str(raw.get("priority") or "")
    )
    entry = refs.get(str(raw.get("ref") or "").strip())
    value = raw.get("value")
    proposal = Proposal(
        kind=kind,
        title=title or span,
        body=span if kind is ItemKind.NOTE else None,
        span=span,
        when=when,
        priority=priority,
        value=float(value) if isinstance(value, int | float) else None,
    )
    target_kind = TARGET_KINDS.get(kind)
    if kind is ItemKind.METRIC_VALUE:
        if entry is None or str(entry.kind) != "metric" or proposal.value is None:
            return replace(proposal, kind=ItemKind.NOTE, body=span or title)
        return replace(proposal, target=entry.key, title=entry.label)
    if target_kind is not None:
        if entry is None or str(entry.kind) != target_kind.value:
            # A tick or completion the model could not tie to something real is kept as a note.
            return with_places(replace(proposal, kind=ItemKind.NOTE, body=span or title), catalog)
        return replace(proposal, target=entry.key, title=entry.label)
    allowed = PLACE_KINDS.get(kind, frozenset())
    if entry is not None and str(entry.kind) in allowed:
        pool = catalog.places + catalog.habits if kind is ItemKind.NOTE else catalog.places
        first = PlaceGuess(
            kind=PlaceKind(str(entry.kind)), key=entry.key, label=entry.label, score=1.0
        )
        others = tuple(
            guess
            for guess in rank_places(f"{title} {span}", pool, kind)
            if (guess.kind, guess.key) != (first.kind, first.key)
        )
        return replace(proposal, places=(first, *others)[:3])
    return with_places(proposal, catalog)
