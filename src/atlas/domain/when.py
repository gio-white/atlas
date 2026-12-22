"""Read dates and times out of what you said, in English or Italian.

Pure and deterministic: `today` is passed in. The capture parser (a local model or the rules)
only copies the words as said ("venerdì prossimo alle 15"); this module turns them into a day and
times, so the same words always give the same answer and are easy to test.
"""

import calendar
import re
import unicodedata
from dataclasses import dataclass
from datetime import date, time, timedelta

DEFAULT_BLOCK_MINUTES = 60


@dataclass(frozen=True)
class When:
    """What a phrase says about time. Every field is optional; `words` is the exact span read."""

    day: date | None = None
    start: time | None = None
    end: time | None = None
    words: str = ""

    @property
    def empty(self) -> bool:
        return self.day is None and self.start is None


_WEEKDAYS: dict[str, int] = {
    "monday": 0,
    "tuesday": 1,
    "wednesday": 2,
    "thursday": 3,
    "friday": 4,
    "saturday": 5,
    "sunday": 6,
    "lunedi": 0,
    "martedi": 1,
    "mercoledi": 2,
    "giovedi": 3,
    "venerdi": 4,
    "sabato": 5,
    "domenica": 6,
}

_MONTHS: dict[str, int] = {
    "january": 1,
    "february": 2,
    "march": 3,
    "april": 4,
    "may": 5,
    "june": 6,
    "july": 7,
    "august": 8,
    "september": 9,
    "october": 10,
    "november": 11,
    "december": 12,
    "jan": 1,
    "feb": 2,
    "mar": 3,
    "apr": 4,
    "jun": 6,
    "jul": 7,
    "aug": 8,
    "sep": 9,
    "sept": 9,
    "oct": 10,
    "nov": 11,
    "dec": 12,
    "gennaio": 1,
    "febbraio": 2,
    "marzo": 3,
    "aprile": 4,
    "maggio": 5,
    "giugno": 6,
    "luglio": 7,
    "agosto": 8,
    "settembre": 9,
    "ottobre": 10,
    "novembre": 11,
    "dicembre": 12,
}

_NUMBER_WORDS: dict[str, int] = {
    "a": 1,
    "an": 1,
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
    "un": 1,
    "uno": 1,
    "una": 1,
    "due": 2,
    "tre": 3,
    "quattro": 4,
    "cinque": 5,
    "sei": 6,
    "sette": 7,
    "otto": 8,
    "nove": 9,
    "dieci": 10,
}

_WD = "|".join(sorted(_WEEKDAYS, key=len, reverse=True))
_MO = "|".join(sorted(_MONTHS, key=len, reverse=True))
_NUM = r"\d{1,2}|" + "|".join(sorted(_NUMBER_WORDS, key=len, reverse=True))

# Each pattern runs on the folded text (lowercase, no accents). Order matters: longer, more
# specific phrases first, so "day after tomorrow" wins over "tomorrow".
_DAY_PATTERNS: tuple[tuple[str, str], ...] = (
    ("iso", r"\b(?P<y>\d{4})-(?P<m>\d{1,2})-(?P<d>\d{1,2})\b"),
    ("slash", r"\b(?P<d>\d{1,2})[/.](?P<m>\d{1,2})(?:[/.](?P<y>\d{2,4}))?\b"),
    (
        "day_month",
        rf"\b(?:(?:on|il|the)\s+)?(?P<d>\d{{1,2}})(?:st|nd|rd|th)?\s+(?:of\s+|di\s+)?"
        rf"(?P<mo>{_MO})\b(?:\s+(?P<y>\d{{4}}))?",
    ),
    (
        "month_day",
        rf"\b(?:on\s+)?(?P<mo>{_MO})\s+(?P<d>\d{{1,2}})(?:st|nd|rd|th)?\b(?:,?\s+(?P<y>\d{{4}}))?",
    ),
    ("after_tomorrow", r"\b(?:the\s+)?day\s+after\s+tomorrow\b|\bdopodomani\b"),
    ("tomorrow", r"\btomorrow\b|\bdomani\b"),
    ("today", r"\btoday\b|\btonight\b|\boggi\b|\bstasera\b|\bstamattina\b|\bstanotte\b"),
    (
        "end_of_month",
        r"\b(?:by\s+|at\s+|entro\s+|a\s+)?(?:the\s+)?end\s+of\s+(?:the\s+)?month\b"
        r"|\b(?:entro\s+|a\s+)?fine\s+(?:del\s+)?mese\b",
    ),
    (
        "next_week",
        r"\bnext\s+week\b|\b(?:la\s+)?settimana\s+prossima\b|\b(?:la\s+)?prossima\s+settimana\b",
    ),
    (
        "in_n",
        rf"\b(?:in|tra|fra)\s+(?P<n>{_NUM})\s+(?P<unit>days?|weeks?|giorni|giorno|settimane|settimana)\b",
    ),
    (
        "weekday",
        rf"\b(?:(?:on|this|next|coming|questo|il|la|prossimo|prossima)\s+)?(?P<wd>{_WD})"
        rf"(?:\s+(?:prossimo|prossima|next))?\b",
    ),
)

_TIME_RANGE = re.compile(
    r"\b(?:from|dalle|da)\s+(?P<h1>\d{1,2})(?:[:.](?P<m1>\d{2}))?\s*(?P<ap1>am|pm)?\s*"
    r"(?:to|until|till|-|alle|a)\s+(?P<h2>\d{1,2})(?:[:.](?P<m2>\d{2}))?\s*(?P<ap2>am|pm)?\b"
    r"|\b(?P<h3>\d{1,2})(?:[:.](?P<m3>\d{2}))?\s*(?P<ap3>am|pm)?\s*-\s*"
    r"(?P<h4>\d{1,2})(?:[:.](?P<m4>\d{2}))?\s*(?P<ap4>am|pm)\b"
)
_TIME_SINGLE = re.compile(
    r"\b(?:at|alle|all'|ore|verso\s+le)\s*(?P<h>\d{1,2})(?:[:.](?P<m>\d{2}))?\s*(?P<ap>am|pm)?\b"
    r"|\b(?P<h2>\d{1,2})(?:[:.](?P<m2>\d{2}))?\s*(?P<ap2>am|pm)\b"
    r"|\b(?P<h3>\d{1,2})[:](?P<m3>\d{2})\b"
    r"|\b(?P<noon>noon|midday|mezzogiorno)\b"
)


def fold(text: str) -> str:
    """Lowercase and strip accents, keeping every character's position (one char in, one out)."""
    out: list[str] = []
    for char in text:
        base = unicodedata.normalize("NFD", char)[0]
        out.append(base.lower() if len(base.lower()) == 1 else char.lower())
    return "".join(out)


def read_when(text: str, today: date) -> When:
    """The first day and time phrase in `text`, resolved against `today` (a local date)."""
    folded = fold(text)
    day, day_span = _read_day(folded, today)
    start, end, time_span = _read_time(folded)
    spans = [span for span in (day_span, time_span) if span is not None]
    if not spans:
        return When()
    lo = min(span[0] for span in spans)
    hi = max(span[1] for span in spans)
    if start is not None and day is None:
        day = today
    return When(day=day, start=start, end=end, words=text[lo:hi].strip())


def strip_when(text: str, when: When) -> str:
    """`text` without the words `when` was read from, tidied for use as a title."""
    if not when.words:
        return text
    index = text.find(when.words)
    if index < 0:
        return text
    cut = text[:index] + text[index + len(when.words) :]
    cut = re.sub(r"\s+([,.;:!?])", r"\1", cut)
    cut = re.sub(r"\s{2,}", " ", cut)
    cut = re.sub(r"\b(?:by|on|at|for|entro|per|il|di|a|alle)\s*$", "", cut.strip(), flags=re.I)
    return cut.strip(" ,;:-")


def block_end(start: time, end: time | None) -> time:
    """The end of a time block: the said end, else one hour later (capped at 23:59)."""
    if end is not None and end > start:
        return end
    minutes = min(start.hour * 60 + start.minute + DEFAULT_BLOCK_MINUTES, 23 * 60 + 59)
    return time(minutes // 60, minutes % 60)


def _read_day(folded: str, today: date) -> tuple[date | None, tuple[int, int] | None]:
    best: tuple[int, date, tuple[int, int]] | None = None
    for name, pattern in _DAY_PATTERNS:
        for match in re.finditer(pattern, folded):
            resolved = _resolve(name, match, today)
            if resolved is None:
                continue
            if best is None or match.start() < best[0]:
                best = (match.start(), resolved, match.span())
            break
    if best is None:
        return None, None
    return best[1], best[2]


def _resolve(name: str, match: re.Match[str], today: date) -> date | None:
    groups = match.groupdict()
    if name == "today":
        return today
    if name == "tomorrow":
        return today + timedelta(days=1)
    if name == "after_tomorrow":
        return today + timedelta(days=2)
    if name == "end_of_month":
        return today.replace(day=calendar.monthrange(today.year, today.month)[1])
    if name == "next_week":
        return today + timedelta(days=7 - today.weekday())
    if name == "in_n":
        count = _number(groups["n"])
        unit = groups["unit"]
        days = count * 7 if unit.startswith(("week", "settiman")) else count
        return today + timedelta(days=days)
    if name == "weekday":
        target = _WEEKDAYS[groups["wd"]]
        ahead = (target - today.weekday()) % 7
        return today + timedelta(days=ahead or 7)
    if name in {"iso", "slash"}:
        return _calendar_date(today, int(groups["d"]), int(groups["m"]), groups.get("y"))
    if name in {"day_month", "month_day"}:
        return _calendar_date(today, int(groups["d"]), _MONTHS[groups["mo"]], groups.get("y"))
    return None


def _calendar_date(today: date, day: int, month: int, year: str | None) -> date | None:
    if year is not None:
        full = int(year) + (2000 if len(year) == 2 else 0)
        try:
            return date(full, month, day)
        except ValueError:
            return None
    try:
        candidate = date(today.year, month, day)
    except ValueError:
        return None
    if candidate < today:
        try:
            return date(today.year + 1, month, day)
        except ValueError:
            return None
    return candidate


def _read_time(folded: str) -> tuple[time | None, time | None, tuple[int, int] | None]:
    ranged = _TIME_RANGE.search(folded)
    if ranged is not None:
        g = ranged.groupdict()
        if g["h1"] is not None:
            h1, m1, ap1, h2, m2, ap2 = g["h1"], g["m1"], g["ap1"], g["h2"], g["m2"], g["ap2"]
        else:
            h1, m1, ap1, h2, m2, ap2 = g["h3"], g["m3"], g["ap3"], g["h4"], g["m4"], g["ap4"]
        end = _clock(h2, m2, ap2)
        start = _clock(h1, m1, ap1 or ap2)
        if start is not None and end is not None:
            if end <= start and end.hour < 12:
                end = time(end.hour + 12, end.minute)
            return start, end, ranged.span()
    single = _TIME_SINGLE.search(folded)
    if single is None:
        return None, None, None
    g = single.groupdict()
    if g["noon"] is not None:
        return time(12, 0), None, single.span()
    for h, m, ap in (("h", "m", "ap"), ("h2", "m2", "ap2"), ("h3", "m3", None)):
        if g[h] is not None:
            start = _clock(g[h], g[m], g[ap] if ap else None)
            if start is None:
                return None, None, None
            return start, None, single.span()
    return None, None, None


def _clock(hour: str | None, minute: str | None, meridiem: str | None) -> time | None:
    if hour is None:
        return None
    h = int(hour)
    m = int(minute) if minute else 0
    if meridiem == "pm" and h < 12:
        h += 12
    elif meridiem == "am" and h == 12:
        h = 0
    elif meridiem is None and 1 <= h <= 6:
        # "at 3" almost always means the afternoon.
        h += 12
    if not (0 <= h <= 23 and 0 <= m <= 59):
        return None
    return time(h, m)


def _number(raw: str) -> int:
    return int(raw) if raw.isdigit() else _NUMBER_WORDS[raw]
