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
    sure: bool = True
    """False when the words never name what the item acts on, so it waits for you even if its
    kind is usually filed at once."""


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
    r"i think|i feel|i noticed|penso che|mi sembra|ho notato)\b[:,.]?\s*",
    re.IGNORECASE,
)
_GOAL_LEAD = re.compile(
    r"^(?:new goal|goal|my goal is|i want to|obiettivo|nuovo obiettivo|voglio)\b[:,.]?\s*"
    r"(?:to\s+)?",
    re.IGNORECASE,
)
_SIDE_QUEST_LEAD = re.compile(
    r"^(?:new side quest|side quest|new project|project|progetto|nuovo progetto)\b[:,.]?\s*",
    re.IGNORECASE,
)
_AMBITION_LEAD = re.compile(
    r"^(?:new ambition|ambition|ambizione|i want to become|voglio diventare)\b[:,.]?\s*",
    re.IGNORECASE,
)
_DONE_LEAD = re.compile(
    r"^(?:i\s+)?(?:did|done|finished|completed|just did|i've done|ho fatto|fatto|ho finito|"
    r"finito|completato|ho completato)\b[:,.]?\s*(?:my\s+|the\s+|il\s+|la\s+|lo\s+|i\s+|le\s+)?",
    re.IGNORECASE,
)
_TASK_LEAD = re.compile(
    r"^(?:i\s+(?:need|have|must|should|want)\s+to|i've got to|i gotta|remember to|"
    r"don't forget to|remind me to|need to|have to|todo|to do|"
    r"devo|dovrei|ricordami di|ricordarmi di|non dimenticare di|bisogna)\b[:,.]?\s*",
    re.IGNORECASE,
)
_HIGH = re.compile(
    r"\b(?:urgent|urgently|asap|important|high priority|top priority|"
    r"urgente|importante|priorit[aà] alta|alta priorit[aà])\b[,.:]?",
    re.IGNORECASE,
)
_LOW = re.compile(
    r"\b(?:low priority|no rush|whenever|bassa priorit[aà]|priorit[aà] bassa|senza fretta)\b[,.:]?",
    re.IGNORECASE,
)
_DISCOURSE = re.compile(
    r"^(?:(?:so|ok|okay|well|also|and|then|right|allora|quindi|poi|anche|e|ecco)\b[,]?\s*)+",
    re.IGNORECASE,
)
# A cue said on its own. Speech to text often ends it with a full stop ("Idea. Look for flats"),
# so it is joined back to the sentence it introduces.
_LONE_CUE = re.compile(
    r"^(?:(?:so|ok|okay|and|also|then|allora|poi|e)[,]?\s+)?"
    r"(?:note(?:\s+to\s+self)?|nota|idea|thought|pensiero|(?:new\s+)?(?:goal|side quest|project|"
    r"ambition)|(?:nuovo\s+)?(?:obiettivo|progetto)|ambizione|todo|to do|"
    r"urgent|important|high priority|low priority|no rush|urgente|importante|"
    r"alta priorit[aà]|bassa priorit[aà]|senza fretta)[.:,!;]*$",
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
    return [_label(clause, catalog, today) for clause in split_clauses(text)]


def split_clauses(text: str) -> list[str]:
    parts = [part.strip(" ,;") for part in _SPLIT.split(text) if part and part.strip(" ,;.")]
    clauses: list[str] = []
    cue = ""
    for part in parts:
        if not any(char.isalnum() for char in part):
            continue
        if _LONE_CUE.match(part) is not None:
            cue = f"{cue} {part}".strip()
            continue
        clauses.append(f"{cue} {part}".strip())
        cue = ""
    if cue:
        clauses.append(cue)
    return clauses


def _label(clause: str, catalog: Catalog, today: date) -> Proposal:
    """Guess the clause's kind and what it acts on, then read its fields."""
    words, _ = _bare(clause)
    if _NOTE_LEAD.match(words) is not None:
        return read_item(ItemKind.NOTE, clause, catalog, today)
    if (lead := _DONE_LEAD.match(words)) is not None:
        rest = words[lead.end() :]
        habit = best_match(rest, catalog.habits)
        if habit is not None:
            return read_item(ItemKind.HABIT_TICK, clause, catalog, today, habit)
        task = best_match(rest, catalog.tasks)
        if task is not None:
            return read_item(ItemKind.COMPLETE_TASK, clause, catalog, today, task)
    if said_number(words, today) is not None:
        metric = best_match(words, catalog.metrics)
        if metric is not None:
            return read_item(ItemKind.METRIC_VALUE, clause, catalog, today, metric)
    for kind in (ItemKind.AMBITION, ItemKind.SIDE_QUEST, ItemKind.GOAL):
        if _LEADS[kind].match(words) is not None:
            return read_item(kind, clause, catalog, today)
    return read_item(ItemKind.TASK, clause, catalog, today)


def read_item(
    kind: ItemKind,
    span: str,
    catalog: Catalog,
    today: date,
    entry: CatalogEntry | None = None,
) -> Proposal:
    """The item `span` (your exact words) describes, once its kind is known: its title, date and
    time, priority, value, and places. `entry` is what it acts on (a tick, value, or completion)
    or the place it was matched to. The rules and the local model both end here, so the same
    words always give the same fields."""
    span = span.strip()
    words, priority = _bare(span)
    when = read_when(words, today)
    past = when.day if when.day is not None and when.day <= today else today
    if kind is ItemKind.COMPLETE_TASK and entry is not None:
        return Proposal(kind=kind, title=entry.label, span=span, target=entry.key)
    if kind is ItemKind.HABIT_TICK and entry is not None:
        return Proposal(
            kind=kind,
            title=entry.label,
            span=span,
            when=When(day=past, words=when.words),
            target=entry.key,
        )
    if kind is ItemKind.METRIC_VALUE and entry is not None:
        value = said_number(words, today)
        if value is not None:
            return Proposal(
                kind=kind,
                title=entry.label,
                span=span,
                when=When(day=past, words=when.words),
                target=entry.key,
                value=value,
            )
    if kind not in _LEADS:
        # A tick, value, or completion that names nothing Atlas knows is kept as a note.
        kind = ItemKind.NOTE
    lead = _LEADS[kind].match(words)
    rest = words[lead.end() :].strip() if lead is not None else words
    rest = rest or words
    if kind is ItemKind.NOTE:
        return Proposal(
            kind=kind,
            title=_title(rest),
            body=_sentence(rest),
            span=span,
            places=_places(rest, catalog.places + catalog.habits, kind, entry),
        )
    if kind is not ItemKind.TASK:
        when = When(day=when.day, words=when.words) if when.day else When()
    title = strip_when(rest, when) or rest
    return Proposal(
        kind=kind,
        title=_title(title),
        span=span,
        when=when,
        priority=priority,
        places=_places(title, catalog.places, kind, entry),
    )


_LEADS: dict[ItemKind, re.Pattern[str]] = {
    ItemKind.NOTE: _NOTE_LEAD,
    ItemKind.AMBITION: _AMBITION_LEAD,
    ItemKind.SIDE_QUEST: _SIDE_QUEST_LEAD,
    ItemKind.GOAL: _GOAL_LEAD,
    ItemKind.TASK: _TASK_LEAD,
}


def _bare(clause: str) -> tuple[str, TaskPriority | None]:
    """The clause without its closing full stop, priority words, and "so" / "allora", and the
    priority said."""
    words = clause.strip().rstrip(".!?")
    priority: TaskPriority | None = None
    if _HIGH.search(words):
        priority = TaskPriority.HIGH
        bare = _HIGH.sub("", words)
    elif _LOW.search(words):
        priority = TaskPriority.LOW
        bare = _LOW.sub("", words)
    else:
        bare = words
    bare = re.sub(r"\s{2,}", " ", bare).strip(" ,")
    return _DISCOURSE.sub("", bare) or bare or words, priority


def said_number(words: str, today: date) -> float | None:
    """The first number in `words` that is not part of a date or time."""
    number = _NUMBER.search(strip_when(words, read_when(words, today)))
    return None if number is None else float(number.group(1).replace(",", "."))


def _places(
    text: str, pool: Iterable[CatalogEntry], kind: ItemKind, entry: CatalogEntry | None
) -> tuple[PlaceGuess, ...]:
    """Ranked places, led by `entry` when something already matched the item to it."""
    ranked = rank_places(text, pool, kind)
    if entry is None or entry.kind not in PLACE_KINDS.get(kind, frozenset()):
        return ranked
    first = PlaceGuess(kind=PlaceKind(entry.kind), key=entry.key, label=entry.label, score=1.0)
    others = (guess for guess in ranked if (guess.kind, guess.key) != (first.kind, first.key))
    return (first, *others)[:MAX_PLACES]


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


def names(text: str, entry: CatalogEntry) -> bool:
    """Whether `text` says the entry's name: at least half of its words, in any form
    ("meditated" names Meditation, "push-ups" names Pushups)."""
    said = re.findall(r"[a-z0-9]+", fold(text))
    joined = "".join(said)
    wanted = {word for word in re.findall(r"[a-z0-9]+", fold(entry.label)) if len(word) >= 3}
    wanted -= _STOPWORDS
    found = [
        word for word in wanted if any(same_word(word, other) for other in said) or word in joined
    ]
    return bool(wanted) and len(found) * 2 >= len(wanted)


def same_word(a: str, b: str) -> bool:
    """The same word in another form: equal, or alike in all but the ending ("chiamo", "chiama")."""
    stem = max(4, min(len(a), len(b)) - 3)
    return a == b or (min(len(a), len(b)) >= 4 and a[:stem] == b[:stem])


def whole_span(span: str, text: str, spans: Sequence[str], today: date) -> str:
    """`span`, or the clause it came from when a model copied the words but left out their date
    ("domani dalle 9 alle 11 lavoro sulla tesi" cut to "lavoro sulla tesi"). A clause that
    several items share keeps its date where the model put it."""
    if not read_when(span, today).empty:
        return span
    for clause in split_clauses(text):
        inside = tokens(clause)
        if tokens(span) and tokens(span) <= inside and not read_when(clause, today).empty:
            shared = [other for other in spans if tokens(other) and tokens(other) <= inside]
            return clause if len(shared) == 1 else span
    return span


# "I had an idea", "so that is a new goal": words about the item next to them, not an item.
_ANNOUNCING = tokens("had have idea thought note new goal task project side quest nota nuovo")


def left_out(text: str, items: Iterable[Proposal], catalog: Catalog, today: date) -> list[Proposal]:
    """Items for the clauses of `text` that `items` do not cover, so nothing you said is lost
    when a model skips it. A clause is covered when at least half of its words are in the items,
    leaving out its date and cue words."""
    covered = set[str]()
    for item in items:
        covered |= tokens(item.span)
    missing: list[Proposal] = []
    for clause in split_clauses(text):
        words = tokens(_label(clause, Catalog(), today).title)
        if words <= _ANNOUNCING:
            continue
        if len(words & covered) * 2 < len(words):
            missing.append(_left_over(clause, catalog, today))
    return missing


def _left_over(clause: str, catalog: Catalog, today: date) -> Proposal:
    """What the rules clearly read in a clause the model skipped, else a note. It waits for you
    either way."""
    item = _label(clause, catalog, today)
    planned = item.when.start is not None or (item.when.day or today) > today
    if item.kind is ItemKind.TASK and not planned and not says_to_do(clause):
        item = read_item(ItemKind.NOTE, clause, catalog, today)
    return replace(item, sure=False)


def says_to_do(span: str) -> bool:
    """Whether the words open like something still to do ("remember to", "devo")."""
    return _TASK_LEAD.match(_bare(span)[0]) is not None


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
