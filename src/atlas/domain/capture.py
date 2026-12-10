"""Capture: turn what you said or typed into proposed Atlas items.

Pure functions only. The services hand in a `Catalog` of what already exists (quests, habits,
metrics, open tasks) and `today`; these functions clean the text, split it into items, guess
each item's kind and fields, and rank where it could go. A local language model can do the
splitting and labelling instead (`services/capture_model.py`); the rules here are the fallback
that always works, and the place ranking and date reading are shared by both.
"""

import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field, replace
from datetime import date, time
from enum import StrEnum

from atlas.domain.enums import TaskPriority
from atlas.domain.when import When, fold, read_when, strip_when

TITLE_MAX = 80
MAX_PLACES = 3


class CaptureSource(StrEnum):
    TEXT = "text"
    VOICE = "voice"


class CaptureStatus(StrEnum):
    """Where the capture is in the pipeline. Whether it still needs you is computed from its
    items, never stored."""

    RECORDED = "recorded"
    TRANSCRIBING = "transcribing"
    PARSING = "parsing"
    READY = "ready"
    FAILED = "failed"


class ItemKind(StrEnum):
    TASK = "task"
    NOTE = "note"
    HABIT_TICK = "habit_tick"
    METRIC_VALUE = "metric_value"
    GOAL = "goal"
    SIDE_QUEST = "side_quest"
    AMBITION = "ambition"
    COMPLETE_TASK = "complete_task"


class ItemState(StrEnum):
    PROPOSED = "proposed"
    AUTO_FILED = "auto_filed"
    APPROVED = "approved"
    DISCARDED = "discarded"


class PlaceKind(StrEnum):
    """Where an item can go. Tasks and notes go under quest items; notes can also go on a habit
    or a task."""

    AMBITION = "ambition"
    GOAL = "goal"
    MILESTONE = "milestone"
    CHAPTER = "chapter"
    SIDE_QUEST = "side_quest"
    TASK = "task"
    HABIT = "habit"


class CaptureRuleError(ValueError):
    """A capture rule was broken (wrong state change, a field the kind does not take, …)."""


# Filed at once, with an undo (decision of 2026-12-09); everything else waits for approval.
AUTO_FILE_KINDS = frozenset({ItemKind.NOTE, ItemKind.HABIT_TICK})

# What each kind can be placed under. A kind missing here takes no place.
PLACE_KINDS: dict[ItemKind, frozenset[PlaceKind]] = {
    ItemKind.TASK: frozenset(
        {
            PlaceKind.AMBITION,
            PlaceKind.GOAL,
            PlaceKind.MILESTONE,
            PlaceKind.CHAPTER,
            PlaceKind.SIDE_QUEST,
        }
    ),
    ItemKind.NOTE: frozenset(PlaceKind),
    ItemKind.GOAL: frozenset({PlaceKind.AMBITION}),
}

# What each kind points at, when it acts on something that already exists.
TARGET_KINDS: dict[ItemKind, PlaceKind] = {
    ItemKind.HABIT_TICK: PlaceKind.HABIT,
    ItemKind.COMPLETE_TASK: PlaceKind.TASK,
}


@dataclass(frozen=True)
class CatalogEntry:
    """Something that exists in Atlas and an item could go under or act on. `key` is the id
    for quest items and tasks, the slug for habits and metrics."""

    kind: PlaceKind | str
    key: str
    label: str


@dataclass(frozen=True)
class Catalog:
    places: tuple[CatalogEntry, ...] = ()
    habits: tuple[CatalogEntry, ...] = ()
    metrics: tuple[CatalogEntry, ...] = ()
    tasks: tuple[CatalogEntry, ...] = ()


@dataclass(frozen=True)
class PlaceGuess:
    kind: PlaceKind
    key: str
    label: str
    score: float


@dataclass(frozen=True)
class Proposal:
    """One item the capture proposes, before you see it."""

    kind: ItemKind
    title: str
    body: str | None = None
    span: str = ""
    when: When = field(default_factory=When)
    priority: TaskPriority | None = None
    target: str | None = None
    value: float | None = None
    places: tuple[PlaceGuess, ...] = ()


# --- cleanup --------------------------------------------------------------------------------

_FILLERS = re.compile(
    r"(?<![\w'])(?:u+m+|u+h+|e+h*m+|hmm+|mmm+|er+m*|ah+|like,|you know,|tipo,|cioè,|insomma,)"
    r"(?![\w'])[,]?",
    re.IGNORECASE,
)


def clean_transcript(raw: str) -> str:
    """Light cleanup only: filler words out, spaces and punctuation tidied, first letter up.
    Your own wording stays."""
    text = _FILLERS.sub(" ", raw)
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"\s+([,.;:!?])", r"\1", text)
    text = re.sub(r"([,.;:!?])(?=[^\s\d,.;:!?])", r"\1 ", text)
    text = re.sub(r",\s*,", ",", text).strip(" ,")
    if not text:
        return ""
    text = text[0].upper() + text[1:]
    if text[-1] not in ".!?":
        text += "."
    return text


# --- splitting and labelling (the rules) ----------------------------------------------------

_SPLIT = re.compile(
    r"(?<=[.!?;])\s+|\n+"
    r"|,?\s+(?:and then|and also|also|then|plus|e poi|poi|inoltre|e anche)\s+"
    r"|,\s+(?:and|e)\s+",
    re.IGNORECASE,
)

_NOTE_LEAD = re.compile(
    r"^(?:note(?:\s+to\s+self)?|nota|idea|thought|pensiero|remember that|ricorda che|"
    r"i think|i feel|i noticed|penso che|mi sembra|ho notato)\b[:,]?\s*",
    re.IGNORECASE,
)
_GOAL_LEAD = re.compile(
    r"^(?:new goal|goal|my goal is|i want to|obiettivo|nuovo obiettivo|voglio)\b[:,]?\s*(?:to\s+)?",
    re.IGNORECASE,
)
_SIDE_QUEST_LEAD = re.compile(
    r"^(?:new side quest|side quest|new project|project|progetto|nuovo progetto)\b[:,]?\s*",
    re.IGNORECASE,
)
_AMBITION_LEAD = re.compile(
    r"^(?:new ambition|ambition|ambizione|i want to become|voglio diventare)\b[:,]?\s*",
    re.IGNORECASE,
)
_DONE_LEAD = re.compile(
    r"^(?:i\s+)?(?:did|done|finished|completed|just did|i've done|ho fatto|fatto|ho finito|"
    r"finito|completato|ho completato)\b[:,]?\s*(?:my\s+|the\s+|il\s+|la\s+|lo\s+|i\s+|le\s+)?",
    re.IGNORECASE,
)
_TASK_LEAD = re.compile(
    r"^(?:i\s+(?:need|have|must|should|want)\s+to|i've got to|i gotta|remember to|"
    r"don't forget to|remind me to|need to|have to|todo|to do|"
    r"devo|dovrei|ricordami di|ricordarmi di|non dimenticare di|bisogna)\b[:,]?\s*",
    re.IGNORECASE,
)
_HIGH = re.compile(
    r"\b(?:urgent|urgently|asap|important|high priority|top priority|"
    r"urgente|importante|priorit[aà] alta|alta priorit[aà])\b[,]?",
    re.IGNORECASE,
)
_LOW = re.compile(
    r"\b(?:low priority|no rush|whenever|bassa priorit[aà]|priorit[aà] bassa|senza fretta)\b[,]?",
    re.IGNORECASE,
)
_DISCOURSE = re.compile(
    r"^(?:(?:so|ok|okay|well|also|and|then|right|allora|quindi|poi|anche|e|ecco)\b[,]?\s*)+",
    re.IGNORECASE,
)
_NUMBER = re.compile(r"\b(\d+(?:[.,]\d+)?)\b")

_STOPWORDS = frozenset(
    {
        "a",
        "an",
        "the",
        "and",
        "or",
        "of",
        "to",
        "in",
        "on",
        "at",
        "for",
        "with",
        "my",
        "me",
        "i",
        "is",
        "it",
        "be",
        "do",
        "this",
        "that",
        "il",
        "lo",
        "la",
        "le",
        "gli",
        "un",
        "una",
        "uno",
        "di",
        "da",
        "del",
        "della",
        "dei",
        "delle",
        "per",
        "con",
        "su",
        "e",
        "o",
        "che",
        "mi",
        "mio",
        "mia",
        "devo",
        "voglio",
        "fare",
    }
)


def rule_proposals(text: str, catalog: Catalog, today: date) -> list[Proposal]:
    """Split cleaned text into proposals with the rules. Always returns at least one item for
    non-empty text, so nothing you said is lost."""
    proposals: list[Proposal] = []
    for clause in split_clauses(text):
        proposal = _label(clause, catalog, today)
        if proposal is not None:
            proposals.append(proposal)
    return proposals


def split_clauses(text: str) -> list[str]:
    parts = [part.strip(" ,;") for part in _SPLIT.split(text) if part and part.strip(" ,;.")]
    return [part for part in parts if any(char.isalnum() for char in part)]


def _label(clause: str, catalog: Catalog, today: date) -> Proposal | None:
    span = clause.strip()
    words = span.rstrip(".!?")
    priority: TaskPriority | None = None
    if _HIGH.search(words):
        priority = TaskPriority.HIGH
        words = _HIGH.sub("", words)
    elif _LOW.search(words):
        priority = TaskPriority.LOW
        words = _LOW.sub("", words)
    words = re.sub(r"\s{2,}", " ", words).strip(" ,")
    words = _DISCOURSE.sub("", words) or words

    if (lead := _NOTE_LEAD.match(words)) is not None:
        body = words[lead.end() :].strip() or words
        return Proposal(
            kind=ItemKind.NOTE,
            title=_title(body),
            body=_sentence(body),
            span=span,
            places=rank_places(body, catalog.places + catalog.habits, ItemKind.NOTE),
        )

    when = read_when(words, today)

    if (lead := _DONE_LEAD.match(words)) is not None:
        rest = words[lead.end() :]
        habit = best_match(rest, catalog.habits)
        if habit is not None:
            day = when.day if when.day is not None and when.day <= today else today
            return Proposal(
                kind=ItemKind.HABIT_TICK,
                title=habit.label,
                span=span,
                when=When(day=day, words=when.words),
                target=habit.key,
            )
        task = best_match(rest, catalog.tasks)
        if task is not None:
            return Proposal(
                kind=ItemKind.COMPLETE_TASK, title=task.label, span=span, target=task.key
            )

    number = _NUMBER.search(strip_when(words, when))
    if number is not None:
        metric = best_match(words, catalog.metrics)
        if metric is not None:
            day = when.day if when.day is not None and when.day <= today else today
            return Proposal(
                kind=ItemKind.METRIC_VALUE,
                title=metric.label,
                span=span,
                when=When(day=day, words=when.words),
                target=metric.key,
                value=float(number.group(1).replace(",", ".")),
            )

    for lead_re, kind in (
        (_AMBITION_LEAD, ItemKind.AMBITION),
        (_SIDE_QUEST_LEAD, ItemKind.SIDE_QUEST),
        (_GOAL_LEAD, ItemKind.GOAL),
    ):
        if (lead := lead_re.match(words)) is not None:
            rest = strip_when(words[lead.end() :], when) or words
            return Proposal(
                kind=kind,
                title=_title(rest),
                span=span,
                when=When(day=when.day, words=when.words) if when.day else When(),
                priority=priority,
                places=rank_places(rest, catalog.places, kind),
            )

    rest = words
    if (lead := _TASK_LEAD.match(rest)) is not None:
        rest = rest[lead.end() :]
    title_words = strip_when(rest, when) or rest
    return Proposal(
        kind=ItemKind.TASK,
        title=_title(title_words),
        span=span,
        when=when,
        priority=priority,
        places=rank_places(title_words, catalog.places, ItemKind.TASK),
    )


def _title(words: str) -> str:
    cleaned = words.strip(" ,;:.-")
    if not cleaned:
        return ""
    cleaned = cleaned[0].upper() + cleaned[1:]
    if len(cleaned) <= TITLE_MAX:
        return cleaned
    cut = cleaned[: TITLE_MAX - 1].rsplit(" ", 1)[0]
    return cut + "…"


def _sentence(words: str) -> str:
    text = words.strip()
    if not text:
        return text
    text = text[0].upper() + text[1:]
    return text if text[-1] in ".!?" else text + "."


# --- where it fits --------------------------------------------------------------------------


def tokens(text: str) -> set[str]:
    return {
        _stem(word)
        for word in re.findall(r"[a-z0-9]+", fold(text))
        if len(word) >= 3 and word not in _STOPWORDS
    }


def _stem(word: str) -> str:
    for suffix in ("ing", "es", "s", "i", "e", "a", "o"):
        if len(word) > 4 and word.endswith(suffix):
            return word[: -len(suffix)]
    return word


def similarity(a: str, b: str) -> float:
    """Share of `b`'s words that appear in `a`, with prefix matches counting (`tax` ~ `taxes`).
    0 when nothing overlaps."""
    left, right = tokens(a), tokens(b)
    if not left or not right:
        return 0.0
    hits = 0.0
    for word in right:
        if word in left:
            hits += 1
        elif any(len(w) >= 4 and (w.startswith(word) or word.startswith(w)) for w in left):
            hits += 0.6
    return hits / len(right)


def rank_places(
    text: str, entries: Iterable[CatalogEntry], kind: ItemKind, *, limit: int = MAX_PLACES
) -> tuple[PlaceGuess, ...]:
    allowed = PLACE_KINDS.get(kind, frozenset())
    scored = [
        PlaceGuess(kind=PlaceKind(entry.kind), key=entry.key, label=entry.label, score=score)
        for entry in entries
        if entry.kind in allowed and (score := similarity(text, entry.label)) > 0
    ]
    scored.sort(key=lambda guess: (-guess.score, guess.label))
    return tuple(scored[:limit])


def best_match(text: str, entries: Sequence[CatalogEntry]) -> CatalogEntry | None:
    """The entry whose name best matches `text`, when at least half of its words are there."""
    best: tuple[float, CatalogEntry] | None = None
    for entry in entries:
        score = max(similarity(text, entry.label), similarity(text, entry.key.replace("-", " ")))
        if score >= 0.5 and (best is None or score > best[0]):
            best = (score, entry)
    return None if best is None else best[1]


# --- state rules ----------------------------------------------------------------------------

_TRANSITIONS: dict[ItemState, frozenset[ItemState]] = {
    ItemState.PROPOSED: frozenset({ItemState.APPROVED, ItemState.DISCARDED, ItemState.AUTO_FILED}),
    ItemState.AUTO_FILED: frozenset({ItemState.PROPOSED}),
    ItemState.APPROVED: frozenset(),
    ItemState.DISCARDED: frozenset({ItemState.PROPOSED}),
}


def check_transition(current: ItemState, target: ItemState) -> None:
    if target not in _TRANSITIONS[current]:
        raise CaptureRuleError(f"an item that is {current.value} cannot become {target.value}")


def check_place(kind: ItemKind, place: PlaceKind | None) -> None:
    if place is None:
        return
    if place not in PLACE_KINDS.get(kind, frozenset()):
        raise CaptureRuleError(f"a {kind.value.replace('_', ' ')} cannot go under a {place.value}")


def needs_review(states: Iterable[ItemState], status: CaptureStatus) -> bool:
    """A capture needs you while it is still running, failed, or has an undecided item."""
    if status in {CaptureStatus.FAILED, CaptureStatus.RECORDED, CaptureStatus.TRANSCRIBING}:
        return True
    if status is CaptureStatus.PARSING:
        return True
    return any(state is ItemState.PROPOSED for state in states)


def with_places(proposal: Proposal, catalog: Catalog) -> Proposal:
    """Fill in place guesses when a proposal came without any (a model's answer)."""
    if proposal.places or proposal.kind not in PLACE_KINDS:
        return proposal
    pool = catalog.places + catalog.habits if proposal.kind is ItemKind.NOTE else catalog.places
    text = proposal.title + " " + (proposal.body or "")
    return replace(proposal, places=rank_places(text, pool, proposal.kind))


def time_or_none(value: str | None) -> time | None:
    if not value:
        return None
    match = re.fullmatch(r"(\d{1,2}):(\d{2})", value.strip())
    if match is None:
        return None
    hour, minute = int(match.group(1)), int(match.group(2))
    if hour > 23 or minute > 59:
        return None
    return time(hour, minute)
